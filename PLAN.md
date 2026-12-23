# AI Agent: next version plan

Goal: spend fewer Claude tokens by handing well-defined, low-risk work to AI (via the website login), without losing quality.

## Where things stand (v2, built)
Safer loop (batch stops on failure, cut-off replies handled, done-guard, secrets redacted), edit/grep/glob/read-range tools, undo, plan mode, todos, questions, background processes, session history/resume, audit log, headless CLI, project memory, git/project detection, optional page download (asks first), Start Menu app.
Offline tests: 65 pass on the v2 server. **Not yet covered by tests or live runs:** the new tools, undo, redaction, CLI paths against the real website, session resume.

## v2.1: prove it (next, small)
1. Tests for every new feature (edit/grep/glob/read ranges, redaction, secret refusal, outside-folder risk, injection warning, undo, ask/todo, background process, cwd persistence, done guard, resume, CLI exit codes).
2. Live canary: `doctor` + one tiny real AI task (about 5-10 KB of data).
3. Eval suite (`eval/`): 8 small tasks with automatic pass/fail checks, run offline with a scripted model, then 3 live. Gives a pass rate so "competent" is a number.

## v3: make delegation save Claude tokens
What to hand to AI (cheap for me to describe, cheap to verify, low risk):
- Bulk/mechanical edits: renames, boilerplate, docs, comments, test scaffolds, format conversions.
- Reading and summarising big files or logs, listing "where is X used".
- Repetitive scripting and data wrangling in a scratch folder.
- First-draft code that Claude then reviews with a diff.

What stays with Claude: design decisions, security-sensitive code, final review, anything touching secrets, anything needing the live internet.

Mechanics:
1. `cli.js run` already returns JSON (summary, files changed, commands, data used). Add `--diff` to include a unified diff, so Claude reviews a diff instead of re-reading files.
2. Delegation brief template: goal, files in scope, how to verify (command), what not to touch. Short briefs = fewer Claude tokens.
3. Auto-verify: AI's `done` is accepted only if the verify command exits 0.
4. Cost log: per task, characters sent/received and a "Claude tokens saved (estimate)" figure, so the saving is measured, not guessed.
5. Parallel workers: two or more AI chats at once (needs several browser tabs; risk: rate limits).
6. A Claude Code skill/instruction ("delegate-to-deepseek") describing when and how to call the CLI.

## v3 interface
Diff review screen (accept/reject per file), keyboard shortcuts, task templates, dark/light, per-folder settings.

## Known limits (honest)
- Safety is pattern-based, not a sandbox. Do not run on untrusted folders.
- The website can change its layout, show CAPTCHAs, or rate-limit; `Check connection` shows what broke.
- Every AI message uses your internet data; the data meter and budget exist for this reason.
- AI is weaker than Claude on hard reasoning: keep it on mechanical work and verify.
