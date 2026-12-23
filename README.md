# AI Agent

A Claude-Code-style agent loop for AI. The model replies with `<run>`, `<write>`, `<read>`, `<done>` actions;
this app runs them, sends back exit codes and errors, and the model fixes its own mistakes.

Start: double-click `start.cmd` (or `node server.js`), then open http://localhost:4317. No installs, no dependencies, local only.

Android: install the AI Agent APK and Termux from F-Droid. Start the agent in Termux with `bash start-termux.sh`; the APK connects to its local server at `http://127.0.0.1:4317`. The agent runs in Termux, not in the APK. For shared phone storage, run `termux-setup-storage` and grant permission.

Connections:
- **AI website (normal login)**: opens an Edge/Chrome window with its own profile (`browser-profile/`, private, git-ignored).
  Sign in to deepseek.com there yourself once. The app only types into the chat box and reads replies; it never sees your password/token.
- **Copy & paste**: no setup; you move text between this app and chat.deepseek.com.
- **Local bridge**: any OpenAI-compatible local server.
- **Offline demo**: scripted run for checking the app works.

Safety: working-folder jail for file read/write; every command needs approval unless "Auto-run safe";
internet/data use (curl, npm install, git push...) and destructive commands ALWAYS ask; Stop kills the whole process tree.

Tests: `node test/run-tests.js` (or `PART=core` / `PART=web` in parallel). Fully offline.
If deepseek.com changes its page, edit the selectors in the `DS` object at the top of the website-provider section of `server.js`.

## Context ledger ("What AI knows")
AI only knows what is typed into its chat, so the app tracks it for every session:
- First message always carries an environment snapshot (date, OS, folder, top-level listing) plus AGENTS.md / CLAUDE.md / README.md if present.
- Every file it reads or writes is recorded with a hash. If a file changes behind its back (you edit it, or a command changes it),
  the new content is attached automatically to the next message (`<context-update>`), or it is told the file was deleted.
- Notes and files you add in the sidebar are marked "not sent yet" until they go out with the next message (and carry into the next task).
- Large files are marked "only part sent" (6000 chars per attachment).
- If AI's chat is lost (new chat opened, messages gone) or you press "resend all", the app opens a fresh chat and resends the whole history.

## Working on this harness (and saving Claude tokens)

- **Run all offline tests:** `node test/all.js` (about 90 checks, no internet, parallel).
- **Free local model:** install Ollama, run `ollama pull qwen2.5-coder`, pick "Free local model" in the app (or `node cli.js run "..." --provider ollama --dir <folder> --diff`). No account, no data, nothing to get suspended.
- **Copy & paste by hand:** a guided two-step card. When you copy AI's reply and return to the app window, it is picked up from the clipboard automatically (the browser asks for clipboard permission once).
- **Slash commands** in the message box: `/plan` `/ask` `/auto` `/stop` `/undo` `/new` `/export` `/resend`.
- **Review cheaply:** `--diff` returns one unified diff of everything a task changed; **Undo all** and **Export** are in the header.
- **Delegating from Claude Code:** see [DELEGATE.md](DELEGATE.md) for what to hand over, the exact commands, and what to check.
- **Data rules:** the AI website option uses your internet data and your account; AI can suspend accounts for automated use. Prefer the local model or manual mode.
