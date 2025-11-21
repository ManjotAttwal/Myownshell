#!/usr/bin/env node

// my-js-shell: a basic shell in Node.js
// Features: builtins (cd, pwd, exit, history, clear, help), run external cmds,
// pipes, redirection, background (&), history file, basic tab-complete.

const os = require('os');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawn } = require('child_process');

const HOME = os.homedir();
const HISTORY_FILE = path.join(HOME, '.myjshell_history');
const BUILTINS = ['cd', 'pwd', 'exit', 'help', 'history', 'clear', 'ls'];

let jobIdCounter = 1;
let backgroundJobs = []; // { id, pid, cmd, status }

// ensure history file exists
try { fs.openSync(HISTORY_FILE, 'a'); } catch (e) { }

function saveHistory(lines) {
    try {
        fs.appendFileSync(HISTORY_FILE, lines.join(os.EOL) + os.EOL);
    } catch (e) {
        // ignore
    }
}
function loadHistory() {
    try {
        return fs.readFileSync(HISTORY_FILE, 'utf8').split(/\r?\n/).filter(Boolean);
    } catch (e) {
        return [];
    }
}

function expandHome(p) {
    if (!p) return p;
    if (p === '~') return HOME;
    if (p.startsWith('~/')) return path.join(HOME, p.slice(2));
    return p;
}

// Very simple tokenizer that respects quotes
function tokenize(input) {
    const tokens = [];
    let cur = '';
    let inSingle = false, inDouble = false, escape = false;
    for (let i = 0; i < input.length; i++) {
        const c = input[i];
        if (escape) { cur += c; escape = false; continue; }
        if (c === '\\') { escape = true; continue; }
        if (c === "'" && !inDouble) { inSingle = !inSingle; continue; }
        if (c === '"' && !inSingle) { inDouble = !inDouble; continue; }
        if (!inSingle && !inDouble && /\s/.test(c)) {
            if (cur !== '') { tokens.push(cur); cur = ''; }
        } else {
            cur += c;
        }
    }
    if (cur !== '') tokens.push(cur);
    return tokens;
}

// Parse a command line into pipeline segments, redirections, background flag
function parseLine(line) {
    line = line.trim();
    const background = line.endsWith(' &') || line.endsWith('&');
    if (background) line = line.replace(/\s*&\s*$/, '');

    // split by pipes, but naive (doesn't handle pipes in quotes well) — okay for now
    const parts = line.split('|').map(s => s.trim());
    const pipeline = parts.map(segment => {
        const tokens = tokenize(segment);
        const cmd = { args: [], stdin: null, stdout: null, stdoutAppend: false, stderr: null };
        let i = 0;
        while (i < tokens.length) {
            const t = tokens[i];
            if (t === '>') {
                cmd.stdout = expandHome(tokens[++i] || '');
                cmd.stdoutAppend = false;
            } else if (t === '>>') {
                cmd.stdout = expandHome(tokens[++i] || '');
                cmd.stdoutAppend = true;
            } else if (t === '<') {
                cmd.stdin = expandHome(tokens[++i] || '');
            } else if (t === '2>') {
                cmd.stderr = expandHome(tokens[++i] || '');
            } else {
                cmd.args.push(t);
            }
            i++;
        }
        return cmd;
    });

    return { pipeline, background };
}

function runBuiltin(cmd, args, rl, cb) {
    switch (cmd) {
        case 'cd':
            {
                const target = expandHome(args[0] || HOME);
                try {
                    process.chdir(target);
                } catch (e) {
                    console.error(`cd: ${e.message}`);
                }
                cb && cb();
            }
            break;
        case 'pwd':
            console.log(process.cwd());
            cb && cb();
            break;
        case 'clear':
            process.stdout.write('\x1b[2J\x1b[0f');
            cb && cb();
            break;
        case 'exit':
            rl.close();
            process.exit(0);
            break;
        case 'help':
            console.log('myjshell - simple Node.js shell\nBuiltins: ' + BUILTINS.join(', '));
            console.log('Supports pipes (|), >, >>, <, 2>, background (&)');
            cb && cb();
            break;
        case 'history':
            {
                const h = loadHistory();
                h.forEach((l, i) => console.log(`${i + 1}  ${l}`));
                cb && cb();
            }
            break;
        case 'ls':
            {
                // minimal ls using spawn to preserve user's expectations
                const spawnLs = spawn('ls', args.length ? args : ['-la'], { stdio: 'inherit' });
                spawnLs.on('close', () => cb && cb());
            }
            break;
        default:
            cb && cb();
    }
}

// Execute a pipeline of commands
function executePipeline(pipeline, background, rl) {
    if (!pipeline.length) return;

    // If single command and builtin, handle directly
    if (pipeline.length === 1 && pipeline[0].args.length > 0 && BUILTINS.includes(pipeline[0].args[0])) {
        const [cmd, ...args] = pipeline[0].args;
        runBuiltin(cmd, args, rl, () => { });
        return;
    }

    let prevStdout = null;
    const procs = [];
    pipeline.forEach((segment, index) => {
        const argv = segment.args.map(a => a.replace(/^~/, '').replace(/^~\//, ''));
        if (argv.length === 0) return;

        // Interpret tildes and env vars inside args
        for (let i = 0; i < argv.length; i++) {
            argv[i] = argv[i].replace(/^~(?=$|\/)/, HOME).replace(/\$(\w+)/g, (_, n) => process.env[n] || '');
        }

        const cmd = argv[0];
        const args = argv.slice(1);

        // Prepare stdio config
        const stdio = ['pipe', 'pipe', 'pipe'];

        // spawn options
        const opts = { cwd: process.cwd(), env: process.env, stdio: stdio };

        const child = spawn(cmd, args, opts);

        child.on('error', (err) => {
            console.error(`${cmd}: ${err.message}`);
        });

        // wire up stdin from previous process or file
        if (prevStdout) {
            prevStdout.pipe(child.stdin);
        } else if (segment.stdin) {
            try {
                const r = fs.createReadStream(segment.stdin);
                r.pipe(child.stdin);
            } catch (e) {
                console.error(`Failed to open ${segment.stdin}: ${e.message}`);
            }
        } else {
            // no prev pipe - inherit from parent if first and not background
            // otherwise leave as pipe (we'll write nothing)
        }

        // handle stdout redirection for last stage
        if (index === pipeline.length - 1) {
            if (segment.stdout) {
                const flags = segment.stdoutAppend ? 'a' : 'w';
                const outStream = fs.createWriteStream(segment.stdout, { flags });
                child.stdout.pipe(outStream);
            } else {
                child.stdout.pipe(process.stdout);
            }

            // stderr
            if (segment.stderr) {
                const errStream = fs.createWriteStream(segment.stderr, { flags: 'w' });
                child.stderr.pipe(errStream);
            } else {
                child.stderr.pipe(process.stderr);
            }
        }

        procs.push({ child, cmd: argv.join(' ') });
        prevStdout = child.stdout;
    });

    // Background handling
    const lastProc = procs[procs.length - 1];
    if (background && lastProc) {
        const jid = jobIdCounter++;
        backgroundJobs.push({ id: jid, pid: lastProc.child.pid, cmd: lastProc.cmd, status: 'running' });
        console.log(`[${jid}] ${lastProc.child.pid}`);
        // don't wait for process exit
        lastProc.child.unref();
    } else {
        // wait for last child to exit
        if (lastProc) {
            lastProc.child.on('exit', (code, sig) => {
                // update background jobs if any ended (rare here)
            });
        }
    }
}

// read-eval loop
function startShell() {
    const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
        prompt: `${process.env.USER || 'user'}:${process.cwd().split('/').pop() || '/'}$ `,
        completer: completer
    });

    // load history into rl
    const hist = loadHistory();
    rl.history = hist.slice().reverse();

    function refreshPrompt() {
        rl.setPrompt(`${process.env.USER || 'user'}:${path.basename(process.cwd()) || '/'}$ `);
        rl.prompt();
    }

    rl.on('line', (line) => {
        line = line.trim();
        if (!line) { refreshPrompt(); return; }

        // save history
        saveHistory([line]);

        // special job builtin: 'jobs'
        if (line === 'jobs') {
            backgroundJobs = backgroundJobs.filter(j => {
                try {
                    process.kill(j.pid, 0);
                    return true;
                } catch (e) {
                    // process died
                    j.status = 'done';
                    return false;
                }
            });
            backgroundJobs.forEach(j => console.log(`[${j.id}] ${j.pid} ${j.status} ${j.cmd}`));
            refreshPrompt();
            return;
        }

        // parse and execute
        const { pipeline, background } = parseLine(line);
        // If single builtin command
        if (pipeline.length === 1 && pipeline[0].args.length && BUILTINS.includes(pipeline[0].args[0])) {
            const [cmd, ...args] = pipeline[0].args;
            runBuiltin(cmd, args, rl, refreshPrompt);
        } else {
            try {
                executePipeline(pipeline, background, rl);
            } catch (e) {
                console.error('Execution error:', e.message);
            }
            // Give a tick to processes to produce output, then show prompt if background
            if (background) {
                refreshPrompt();
            } else {
                // Wait briefly — since we don't track each child fully, show prompt anyway.
                // For a better implementation, track last child 'close' event and then prompt.
                setTimeout(refreshPrompt, 50);
            }
        }
    });

    rl.on('close', () => {
        console.log('Goodbye.');
        process.exit(0);
    });

    // Ctrl+C handling
    rl.on('SIGINT', () => {
        process.stdout.write('\n(press ^D or type exit to quit)\n');
        refreshPrompt();
    });

    refreshPrompt();
}

function completer(line) {
    const tokens = line.split(/\s+/);
    const last = tokens[tokens.length - 1] || '';
    // Offer builtins + file names
    const completions = BUILTINS.concat(fs.readdirSync(process.cwd()));
    const hits = completions.filter(c => c.startsWith(last));
    return [hits.length ? hits : completions, last];
}

startShell();