# AI Agent

Local agent loop with no dependencies. Runs on Windows (PowerShell) and Termux (bash).

## Commands
- Start: `node server.js`, then http://localhost:4317
- Test: `node test/all.js`
- Check one file: `node --check <file>`

## Folders
- `server.js`: HTTP server, sessions, agent loop, phone access
- `lib/`: protocol, tools, safety, platform
- `public/`: the web app
- `test/`: offline tests

## Hard rules
- No new dependencies without asking.
- Never read or commit `.env` files, `data/` or `browser-profile/`.
- Ask before using internet data, installing, pushing or publishing.
- Keep phone clients unable to approve flagged commands.

## Self-correction
- Check edits by reading results or running tests before saying they work.
- Keep PowerShell and bash differences in mind.
