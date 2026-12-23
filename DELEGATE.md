# Delegating work from Claude Code to this harness (to save Claude tokens)

**Hand over:** mechanical, easily verified work: bulk renames and edits, boilerplate, docs and comments, test scaffolds, format conversions, summarising large files or logs, repetitive scripts in a scratch folder.
**Keep in Claude:** design decisions, security-sensitive code, final review, anything touching secrets, anything needing the live internet.

## Command
```
node D:\Code\Tools\deepseek-agent\cli.js run "<brief>" --dir <folder> --provider ollama --diff --max-steps 15 --out result.json
```
- `--provider ollama` is free and offline (needs Ollama + a model). `--provider web` needs `--data-ok` and a signed-in, non-suspended AI account (uses data; automating the site may breach AI's terms). Manual mode needs a human, so it cannot be headless.
- Risky commands are denied unless `--allow-risky`. Exit codes: 0 done, 1 failed, 2 usage, 3 timeout.

## A short brief saves the most tokens
Goal in one sentence, the files in scope, the **verify command** that must pass, and what not to touch. Example:
"Rename function foo to bar in src/ (all uses). Verify: `python -m pytest -q` passes. Do not touch tests/fixtures."

## Review cheaply
Read `result.json`: `summary`, `commands` (ok/exit), `filesChanged`, `denied`, and `diffs` (unified diff per file). Review the diff, not the files. If it is wrong, restore with **Undo all** in the app (or `/undo`), or re-run with a sharper brief.

## Rules of thumb
- If the first run fails verification, fix the brief once; do not loop. Do the task yourself instead.
- Small local models make more mistakes: always run the verify command yourself after reading the diff.
