# 📟 My JS Shell

*A custom shell written in Node.js for macOS*

My JS Shell is a lightweight, customizable shell built entirely using
**Node.js**.\
It supports built-in commands, external command execution, pipelines,
redirection, background jobs, history, and basic tab-completion.

This project is great for learning how shells work internally, and it
can be extended into a fully-customized terminal experience.

## 🚀 Features

### ✔ Built-in commands

-   `cd` -- Change directory\
-   `pwd` -- Show current directory\
-   `ls` -- List files (wrapper around system `ls`)\
-   `history` -- Show command history\
-   `clear` -- Clear screen\
-   `help` -- Show help\
-   `exit` -- Exit the shell

### ✔ Supports:

-   **Pipes** --- `ls | grep .js`\
-   **Redirection** --- `node app.js > out.txt`\
-   **Append redirection** --- `echo test >> log.txt`\
-   **Error redirection** --- `cmd 2> error.log`\
-   **Input redirection** --- `cat < file.txt`\
-   **Background execution** --- `npm start &`\
-   **Basic tab-completion** (builtins + files)\
-   **History saved to:** `~/.myjshell_history`

## 📦 Project Structure

    my-js-shell/
    ├── index.js
    └── package.json

## 🛠 Installation (Local Development)

### 1. Clone the repository

    git clone https://github.com/YOUR_USERNAME/my-js-shell.git
    cd my-js-shell

### 2. Make the script executable

    chmod +x index.js

### 3. Link it globally (optional)

    npm link

This creates a global command:

    myjshell

## ▶️ Usage

### Start the shell:

    myjshell

or run directly:

    node index.js

## 🔄 Uninstall / Remove Global Link

    npm unlink -g my-js-shell

or inside the project:

    npm unlink
    npm unlink -g my-js-shell

## ⚠️ Notes & Limitations

This is a learning-oriented shell and does **not** implement full POSIX
features.

## 🧩 Future Improvements

-   Color themes\
-   Better auto-completion\
-   Full job control\
-   Built-in scripting language\
-   Environment variable handling\
-   Modular architecture

## 📝 License

MIT License
