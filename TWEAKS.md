# TWEAKS: harness and house-rule suggestions (from the 21 Dec 2026 s-26-12-21 session)

Written offline from the project's own traces: `projects/s-26-12-21/.work/` (17 throwaway scripts: `fetch.cjs`, `fetch.ps1`, `probe.cjs` to `probe5.cjs`, `bsearch.cjs`, `bnews.cjs`, `ctx.cjs`, `ctx2.cjs`, `links.txt` to `links4.txt`), `data/audit-2026-12-21.jsonl` (527 actions) and `.dsagent/memory.md`. No agent code was changed. Items are ordered by expected saving.

## 1. What wasted turns on 21 Dec, and the fix for each

| Waste | Evidence | Fix |
|---|---|---|
| **Research plumbing rediscovered.** Five probe scripts and three fetchers (ps1, cjs, bsearch) were written to find a way past blocked sites; the result was learned again from scratch. | `.work/probe*.cjs`, `fetch.ps1` then `fetch.cjs`; `research.md` ends with a "Blocked:" list (Forbes 403, Reuters, MSN, WION, The Week) | Keep the *result* in memory, not the scripts: a per-host table in `.dsagent/memory.md` (`blocked: forbes.com, reuters.com, msn.com, wionews.com; works: dw.com, cbsnews.com, androidauthority.com, malaysiasun.com; Google News links resolve via data-n-au`). Make `<fetch urls="...">` write that table itself when a host fails (403, empty body, "Access Denied") and consult it first, so a blocked host is skipped with a one-line "known blocked" instead of a retry. Also have `<fetch>` strip HTML to text and save to `<project>/.work/sources/<host>-<slug>.txt` so the research file can cite the path. |
| **One question at a time reads.** Reads of single files, then one grep, then another read. | 527 audit rows, long runs of `read`/`grep`/`run Get-Content` | Add `<read paths="a,b,c" max="2000">` (parallel, truncated heads) and let `<grep>` take `paths`. Cap at 6 files per call. Encourage in the system prompt: "if you will need two files, read both in one tag". |
| **Approval gates in series.** Each `run` waited for its own approval. | audit shows `run` rows one by one; owner approved commands separately | Add a **batch approval**: one card listing every command the model proposes in the same reply, with Approve all / per-line toggles. Data-using and heavy commands still ask separately. Remembered permissions (`.dsagent/allow.json`) should key on *command shape* (`node essay/essay.cjs check *`, `ffprobe *`), not exact strings, and be shown in one editable list in the sidebar. |
| **`node -e` quoting.** Inline JS in PowerShell breaks on quotes, `$`, backticks; fixes cost turns. | many short `probe*.cjs` files exist because inline failed | Add a `<script lang="node|py|ps1">` tag: the app writes the body to a temp file under `<dir>/.dsagent/tmp/` and runs it, so there is no shell quoting. In the system prompt: "never use `node -e` or `python -c`; use `<script>`". Delete the temp file afterwards (or keep the last 5). |
| **Cold start from prose handoffs.** New sessions re-learn the pipeline from the prose in `CLAUDE.md` (very long) and `HANDOFF.md`. | `CLAUDE.md` is ~200 lines of rules and dated state; `.dsagent/memory.md` holds one hard-won tip. | Keep reading `HANDOFF`/`CONTINUE` on the first message, but also read a short **machine file** `.dsagent/context.json` (see section 3) with exact commands, paths and gotchas. Prose is for people; JSON for cold starts. |

## 2. Tool, tag and default changes

1. `<fetch urls="a,b,c">`: already parallel and cached. Add `as="text"` (default, stripped), `max="3000"` per URL, and a **data estimate line** before approval ("about 150 KB, 4 pages") because the owner is on limited data bundles. Never auto-run on `--provider web`.
2. `<read paths=...>` and `<grep paths=...>` (above).
3. `<script lang=...>` (above). Also `<run timeout="60">` default 120 s with a clean kill of the process tree (exists for Stop; apply to timeout).
4. `<verify>` tag: the model states the command that must pass; the app runs it after `<done>` and attaches pass/fail. DELEGATE.md already demands a verify command; make it machine-enforced.
5. **Heavy-job gate** (exists): add `ffprobe`, `ffmpeg -i ... -f null`, loudness (`ebur128`) and frame grabs to a *light* class (no AC check, no approval), because Claude's review sessions need them. Keep `blender`, `ffmpeg` encodes, `essay.cjs render`, `animate-all.ps1` in the heavy class.
6. **Timing meter** (exists): log the three numbers (model / you / tools) at the end of each task into the audit row, so "where did the time go" is a one-line answer in `result.json`.
7. **Media files skipped by the change tracker** (exists): also skip `projects/*/media/**`, `*.wav`, `*.mp3`, `*.mp4`, `*.blend`, `*.png`, `*.jpg` in the *context-update* path, not only the tracker, so a re-render does not attach binaries.
8. **`result.json`**: add `nextSteps` (model's own list), `assumptions` (what it guessed) and `unverified` (claims with no tool output behind them). Claude reviews those three first and the diff second.
9. **Phone access (opt-in)**: keep off by default; require the AC-power and data checks to still apply; phone clients must not be able to approve data-using or heavy commands (view and `/stop` only unless the owner enables more).
10. **Ollama default for research-free work**; DeepSeek website stays off until the suspension ends on 24 Dec 2026 (and `--provider web` already needs `--data-ok`). Treat the `web` provider as unavailable and the audit log as the evidence.

## 3. A project context file for this repo (cold-start fix)

Add `D:\Code\videos\.dsagent\context.json` (hand-written once, short):

```json
{
  "commands": {
    "check": "node essay/essay.cjs check <id>",
    "kit": "node essay/essay.cjs kit <id>",
    "news": "node essay/tools/news.cjs",
    "tests": "python3 -m pytest tests -q -p no:cacheprovider",
    "draft_one": "& \"C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe\" -b --factory-startup --python essay\\blender\\stills.py -- --project <id> draft NN"
  },
  "paths": { "projects": "projects/<id>/", "research": "projects/<id>/research.md", "sources": "projects/<id>/.work/sources/", "stock": "assets/stock/" },
  "gotchas": [
    "stills-all.ps1 -Only takes one id, not a comma list",
    "power guard blocks renders on battery",
    "never run two Blender renders at once",
    "Forbes, Reuters, MSN, WION, The Week block automated fetch"
  ],
  "never": ["git push", "render without Approve", "post", "edit CLAUDE.md"]
}
```

The agent reads it on the first message together with HANDOFF/CONTINUE. It is a bounded, structured replacement for rediscovering commands.

## 4. House rules to add to `D:\Code\videos\CLAUDE.md` (proposed text, not applied)

```
## Delegating to the DeepSeek Agent (owner rule, 21 Dec 2026)
- Brief it with: one-sentence goal, files in scope, the verify command, what not to touch (see D:\Code\Tools\deepseek-agent\DELEGATE.md). Read its result.json (summary, assumptions, unverified, diffs) before anything else.
- Hand over only: fetching and saving source text (after the owner approves the data), summarising saved source text into a draft research table, running `essay check`/`kit` and reporting the lines, drawing contact sheets and ffprobe/loudness numbers, bulk renames, boilerplate, scratch scripts, formatting conversions.
- Never hand over: choosing the story, setting FACT/REPORTED/CLAIM/UNVERIFIED labels, editing the script's claims, picking who is quoted, posting or scheduling, judging sound, caption feel or picture quality, any render approval, any git push, anything using a login or secret.
- Anything the agent writes into research.md or script.md is a draft: Claude re-reads each cited source line before the label stands.

## Research plumbing (owner rule, 21 Dec 2026)
- Do not write a new fetch/probe script per video. Use the agent's `<fetch urls=...>` (or `essay/tools/news.cjs` for headlines) and save text to projects/<id>/.work/sources/. Record blocked hosts in .dsagent/memory.md the first time they fail.
- Ask the owner once, up front, for the whole research data budget (pages and roughly KB), not one fetch at a time.
- When a script is needed, write it to a file and run it; never use node -e or python -c inside PowerShell.

## Handoff format (owner rule, 21 Dec 2026)
- End a session by updating HANDOFF.md AND .dsagent/context.json when a command, path or gotcha changed. State the next three actions as exact commands.
```

## 5. What is safe to delegate, and what is not

**Safe for DeepSeek or a local Ollama model (mechanical, checkable by a command or by reading a diff):**
- Fetch and save source text once the owner has approved the data use; strip HTML; list titles and dates per source.
- First-draft `research.md` table *rows* from saved text: line, quote, source, date. Labels are left blank or "TO CHECK".
- Run `essay check`, `kit`, `ffprobe`, loudness measurement, frame extraction, contact sheets; report the lines verbatim.
- Cleanup of stale files (list first, owner approves delete), rename of project folders per the naming rule, image-credits table generation from `Commons` file metadata already on disk.
- Boilerplate: new project skeleton from `plan.json` schema, news-log day entries from a template, termux/voice scripts, test scaffolds.
- Local Ollama only: summarising long logs, format conversion, comment/doc writing. Always run the verify command afterwards.

**Must stay with Claude (or the owner):**
- Choosing and scoring the story; deciding the hook; every FACT / REPORTED / CLAIM / UNVERIFIED label and the "OpenAI says" attribution wording (the 21 Dec hook is an example where a small model would state a REPORTED event as fact).
- Anything judged by ear or eye: voice delivery, music mood, loudness feel, caption readability, picture quality, brand fit. Claude can only measure numbers; the owner listens and looks.
- Render approvals, posting, scheduling, git push/pull, uploads, anything using data bundles beyond what the owner approved, anything touching logins, tokens or the suspended DeepSeek account.
- Editing CLAUDE.md, the hard rules, and the studio's approval gate.
- Final read of what the agent wrote: sources cited must be re-opened by Claude before a claim goes on screen.

## 6. Smaller observations
- `DELEGATE.md` is generic; add a "this repo" paragraph that points at section 4 above and at `.dsagent/context.json`, so the brief template fits video work (verify command = `essay check <id>` shows no SYNC/LOFT/HOST/BROLL/MUSIC/SPEECH lines).
- 527 audit rows in one day: add a per-task **summary row** (turns, tools, data used, time split) so the owner sees if a task was worth delegating.
- Memory file: only one tip is there; make the agent append a line after every non-trivial discovery (blocked host, quirk of a script, a flag) so the next cold start does not repeat it. Keep it under 40 lines, newest first, prune on write.
- The 21 Dec session also lost time to the power guard's `-Only` quirk (single id only) and an old `prompts.md` that still describes generated stills; fix the script parameter and delete or mark the file so a fresh session does not follow it.
