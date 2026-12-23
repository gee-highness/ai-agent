---
name: summarize-folder
description: Explain what a folder or project contains and how to run it, without changing anything
icon: 📂
placeholder: Optional: which folder
data: none
mode: plan
---
Read-only task. In ONE batch: `glob` for `*`, `read` the README / CLAUDE.md / HANDOFF.md / package.json (whichever exist). Then answer in 10 lines or fewer: purpose, main files, how to run, how to test, what looks unfinished. Do not write or run anything. Finish with `<done>`.
