# AI Agent — Tools & Tech Inventory

Snapshot: 2026-12-23. Offline tests: **150 passed, 0 failed** (web 6, core 59, features 85).
Node on this PC: v26.14.0. **No `.git` folder exists here**, so "recent changes" below is by file timestamp, not git history.

---

## 1. Recent changes (newest file writes first)

| Time | File | What it is |
|------|------|-----------|
| 12:49 | `public/index.html` | web UI (biggest file, ~89 KB) |
| 12:43 | `TODO.md` | this session's plan/checklist |
| 12:40 | `handoff.js` | writes a handoff summary for a fresh chat |
| 12:39 | `server.js`, `lib/checkpoint.js` | server + git checkpoint/rollback |
| 12:38 | `docs/colab-gpu-guide.html` | Colab guide page |
| 12:35 | `test/features.js`, `lib/tools.js` | tests + action executors |
| 12:33 | `public/sw.js`, `public/offline.html`, `selftest.js`, `start-termux.sh`, `docs/remote-access.md` | PWA offline support, self-test, Termux start, remote docs |
| 12:31 | `lib/transfer.js`, `lib/trial.js`, `lib/health.js` | task export/import, trial branch, disk/battery warnings |
| 12:21–12:10 | `lib/ollama.js`, `lib/profile.js`, `lib/protocol.js`, `lib/store.js`, `lib/repomap.js`, `lib/shortprompt.js`, `bench.js`, `doctor.js` | model limits, protocol, persistence, repo map, small-model prompt, bench, doctor |
| earlier today | Electron desktop wrapper, GitHub workflows, docs, rename to "AI Agent", Claude scaffolding | see sections below |

---

## 2. TODO status

Counts from `TODO.md`: **43 done, 72 open**.

**Done (all checked):** rename to AI Agent, Claude workspace scaffolding, Colab block, NotebookLM guide, docs pages, GitHub Actions workflows, desktop Electron scaffold, mobile/UI pass (not device-tested), loop breaker, forgiving edits, fake-loop tests.

**Open — launch blockers:**
- Desktop verify with no Node installed; no orphan processes on quit
- Create GitHub repo, enable Pages, tag `v0.1.0`, run release workflow, verify release assets
- Install Ollama locally (`winget`), pull `qwen2.5-coder:14b`, create `-jarvis` tag, connect app
- NotebookLM audit before tagging
- Live checks: tunnel URL returns 200 on `/api/tags`; reply starts with "Sir"

**Open — features (many "first version written; not tried by hand"):**
- Small-model director: size detection, editable plan, check-after-edit blocking, repo-map picks per step, git checkpoint + replay timeline, benchmark pass rate, explain-before-approve
- Futuristic layer: lessons learned, live task map, voice, stuck-step brief, screenshot, device handoff
- Copy/paste backlog: phone share, split long results, compact mode, batch reads, handoff, repair button, message preview, cost estimate
- Safety/control: plain preview, trial branch, protected files, approval profiles, PIN, device manager
- Comfort: file picker, search, "where we left off", attachments, playbook picker, one-tap answers, snippets, project cards, templates, read aloud, session report, tablet layout, offline history, light/dark
- Termux/devices: setup checker, resume after Android kills app, battery/storage warning, widget shortcut, export/import, device switch, remote access, self-test
- Model connections: clipboard watch, API key field/preset, rate-limit handling, free-tier privacy warning
- Automation with 3–60 s delays so deepseek doesn't detect a bot

---

## 3. Everything used (tools + tech) — pros & cons

### Runtime & language

| Item | Used for | Pros | Cons |
|------|----------|------|------|
| **Node.js built-ins only** (`http`, `fs`, `path`, `os`, `crypto`, `child_process`, `async_hooks`, `fetch`) | whole app, no `node_modules` | zero install, works offline, tiny, portable to Termux | hand-rolled HTTP routing, static file serving, test runner; must re-implement things frameworks give free |
| **CommonJS `require`** | all modules | simple, no build step | no tree-shaking, no ESM, no type checking |
| **Plain JavaScript (no TypeScript)** | all code | no compile step, fast edits | no type safety; the protocol is string-parsed, easy to break silently |
| **Custom test harness** (`test/all.js`, `run-tests.js`, `features.js`) | 150 offline checks, run in parallel (`web`/`core`/`features`) | offline, fast, no deps, fake bridge + fake chat page | no coverage report, no watch mode, no standard reporter; tests live in big files |
| **PowerShell** (Windows 11) | launchers, installers, `doctor`, battery check, hooks | built-in, no install | different syntax from bash; some scripts are Windows-only |
| **bash** | Termux scripts (`start-termux.sh`, `termux-shortcut.sh`), Claude hooks | works on Android/Linux | not usable on Windows without Git Bash/WSL |
| **Python** | `docs/colab-ollama-tunnel.py` (Colab cell) | required by Colab, works on free T4 | one more language; only lives in docs |
| **YAML** | GitHub Actions workflows | standard CI | no local linting; errors show only on GitHub |

### Agent loop & protocol

| Item | Used for | Pros | Cons |
|------|----------|------|------|
| **Custom XML-ish tag protocol** (`<run>`, `<edit>`, `<read>`, …) via `lib/protocol.js` | model output → actions | works with chat websites and any local model; no function-calling support needed; human-readable; easy to copy/paste | model must follow format exactly; needs repair messages, completeness check, fence rules; no schema validation; small models fail more |
| **Function calling / JSON tool schemas** (not used) | alternative | typed args, fewer format errors | not available on chat.deepseek.com; needs API access |
| **Model size profiles** (`lib/profile.js`, `shortprompt.js`) | limits by model size (ctx, chars, read/out) | small models don't get flooded; lower temperature for local | heuristics, not measured; thresholds may be wrong |
| **Repo map** (`lib/repomap.js`) | picks files related to the task, skips secrets/noise | saves context/tokens | keyword matching only; can miss files |
| **Context ledger** (`lib/ledger.js`) | tracks what the model was told and what changed behind its back | model stays in sync; "not sent yet" markers | more bookkeeping code; large attachments get clipped (6000 chars) |
| **Prompt-injection warning** (`looksInjected` in `safety.js`) | warn when file content looks like instructions | cheap guard | pattern-based, bypassable |

### Model providers

| Item | Used for | Pros | Cons |
|------|----------|------|------|
| **DeepSeek website provider** (`lib/webprovider.js`, DevTools protocol, Edge/Chrome profile `browser-profile/`, port 9333) | normal login, no API key | uses your existing account; no token handling | breaks when the site changes; CAPTCHAs; rate limits; only one deepseek-web task at a time; browser window must stay open |
| **CDP / DevTools protocol** | typing into the chat box, reading replies | no dependencies (raw WebSocket/HTTP) | fragile selectors in `DS` object; needs a debuggable browser; security surface (debug port) |
| **OpenAI-compatible bridge** (`/api/bridge-models`) | Ollama, other local servers, tunnels | one interface for many models; local privacy | guard must allow tunnel hosts (`trycloudflare`, `ngrok`, `loca.lt`); stream:false only |
| **Ollama (local)** + `Modelfile.jarvis` + `-jarvis` tag | primary free local model, `qwen2.5-coder:14b` | free, private, offline, system prompt baked in | needs GPU/RAM for 14b; not installed yet on this PC; model weaker than hosted |
| **Colab + tunnel** (`docs/colab-gpu-guide.html`, `colab-ollama-tunnel.py`) | free T4 GPU Ollama when local is too slow | free GPU; guide covers zstd, model ladder, keep-alive | free Colab disconnects; tunnel flags fiddly (`--http-host-header`, `--protocol http2`); data leaves your PC |
| **Manual copy/paste** provider | no setup fallback | works anywhere, no internet from app | human in the loop every step |
| **Offline demo provider** | scripted run for tests/self-test | deterministic tests, no internet | not a real model |
| **DeepSeek API preset** (planned) | official API key field | stable, faster than website scraping | costs money; key storage; rate caps |

### Safety, undo, persistence

| Item | Used for | Pros | Cons |
|------|----------|------|------|
| **Pattern-based safety guard** (`lib/safety.js`: `inside`, `riskOf`, `looksInjected`, `isHeavy`, `NOISE_DIRS`, `makeMatcher`, `redact`) | working-folder jail, risky-command detection, secret redaction | zero deps, transparent, fast | **not a sandbox** — regex/pattern bypasses possible; documented limit |
| **Approval flow + "Auto-run safe"** | every command asks unless safe | user stays in control | approval fatigue; phone clients cannot approve flagged commands (on purpose) |
| **Workspace tracker + undo** (`lib/tracker.js`, `/api/undo`, `/api/undo-all`) | records file contents so every action (even shell) is visible and undoable | covers shell side-effects | snapshots are memory/disk heavy on big trees; undoing shell side-effects outside tracked files is impossible |
| **Git checkpoints** (`lib/checkpoint.js`, `refs/agent/<task id>`, `/api/rollback`) | save/restore tracked files per task without touching working tree | real version control; replay timeline | only works in a git repo — **this folder has none**; not tried by hand |
| **Trial branch** (`lib/trial.js`, `/api/trial`) | try a task on its own branch, accept (merge) or discard (stash) | safe experiments, nothing lost | requires git; branch noise; untested |
| **Session store + audit log** (`lib/store.js`) | history across restarts, append-only audit | resume, accountability | plain files in `data/` (protected, not committed); no rotation |
| **Task export/import** (`lib/transfer.js`, `/api/task-export`, `/api/task-import`) | move a task between devices as JSON; project notes/check command/protected list | phone↔PC handoff without network | manual file move; no merge |
| **Health warnings** (`lib/health.js`) | low disk, low battery (Win32_Battery / Termux:API) | prevents half-finished long commands | Termux:API needed on Android; Windows only for battery |

### Tools the agent can call (`lib/tools.js`)

`read` (with range, max 400 lines / 5 MB), `write`, `edit` (exact match, `all`, forgiving closest-match), `grep`, `glob`, `run` (timeout 5–600 s, output clipped at 12 000 chars), `bg` (start/read/stop background process, tree kill via `taskkill /T /F` or process group), `ask`, `todo`, `remember`, `skill`, `newskill`, `fetch` (URLs, cached 1 day, batched, needs owner OK), `done`, plus `stop`.

- Pros: small, uniform, every action emits UI events, goes through approval, is audited and tracked for undo; plan mode blocks anything that writes.
- Cons: all in one 30 KB file; XML parsing is regex-based; `run` output clipping can hide the real error; no per-tool JSON schema.

### Skills & memory

| Item | Used for | Pros | Cons |
|------|----------|------|------|
| **Skills system** (`lib/skills.js`, `skills/*/SKILL.md`, `.dsagent/skills`) | load playbooks on demand (`fix-failing-tests`, `research-batch`, `summarize-folder`, `video-review`, `write-handoff`); `newskill` saves project ones | cheap context, reusable, user-approved | markdown, no validation; project skills can carry injected text (warning only) |
| **`<remember>` notes** | durable project facts shown at task start | cheap long-term memory | user must curate; no search yet |
| **`AGENT_INSTRUCTIONS.md` + `withInstructions()` + `Modelfile.jarvis`** | 5-phase "Jarvis" workflow prepended for localhost/tunnels; SYSTEM baked into model tag | consistent persona ("Sir"), shorter runtime prompt | must keep 3 copies in sync (file, Modelfile, server patch) |

### Frontend

| Item | Used for | Pros | Cons |
|------|----------|------|------|
| **Single-file web app** (`public/index.html`, ~89 KB vanilla JS/CSS) | UI: chat, approval cards, diff, todo, sidebar, phones | no build, works offline, one file to edit | huge single file; no framework/reactivity; harder to test |
| **PWA**: `manifest.webmanifest`, `sw.js`, `offline.html`, `icon-192/512.png` | install on phone, offline shell/history | works on Android home screen | service-worker cache staleness; not yet tried on a device |
| **Phone access** (LAN server `0.0.0.0:4317`, `/pair`, QR from `lib/qr.js`, device manager `/api/remote`) | use from phone on same Wi-Fi | no app install; device revoke; code expiry; lockout after wrong codes | LAN only; pairing code is the only auth; phone cannot approve flagged commands |
| **Offline QR** (`vendor/qrcode` MIT core, `lib/qr.js`) | pair URL as SVG | no network, no CDN | vendored code to keep updated |
| **Docs site** (`docs/index.html`, `style.css`, `notebooklm-guide.html`, `colab-gpu-guide.html`, `remote-access.md`) | download cards, guides | static, GitHub Pages ready | `__REPO_URL__` / `__PAGES_URL__` placeholders must be filled by workflow |

### Desktop & Windows packaging

| Item | Used for | Pros | Cons |
|------|----------|------|------|
| **Electron 33.4.11** (`desktop/main.js`) | desktop app: single-instance lock, copy payload to `userData/runtime-<version>`, spawn server with `ELECTRON_RUN_AS_NODE=1`, wait for 4317, 1320×880 sandboxed window, tray, kill on quit | runs with no Node installed; tray; own window | ~100+ MB; bundled Chromium; `asar:false` payload copy; signature/AV warnings; orphan-process risk untested |
| **electron-builder 25.1.8** | targets: win `nsis`+`portable`, mac `dmg`+`zip`, linux `AppImage`+`deb`; artifact `AI-Agent-${version}-${os}-${arch}.${ext}` | one config, all platforms via CI | no code signing (SmartScreen/Gatekeeper warnings); no auto-update; mac builds unsigned |
| **Windows launchers**: `start.cmd`, `launch.vbs`, `launch.ps1`, `install-startmenu.ps1`, `stop.ps1`, `assets/deepseek-agent.ico` | double-click start, hidden launch, Start Menu shortcut, stop tree | familiar Windows UX, no install | several overlapping scripts to maintain; ico still named `deepseek-agent` |
| **Termux scripts**: `start-termux.sh`, `termux-shortcut.sh` | run agent on Android | phone as host | Android kills background apps; no wake-lock/resume yet |

### CI/CD & release

| Item | Used for | Pros | Cons |
|------|----------|------|------|
| **GitHub Actions** `.github/workflows/desktop-release.yml` (tag `v*`, matrix win/linux/mac, Node 22, `gh release upload --clobber`) | build and publish installers + docs + tunnel script | repeatable release, free runners | **no test workflow in CI** (tests are local only); uses `npm install` in `desktop/` (internet); relies on `sed -i.bak`; mac dmg unsigned |
| **GitHub Pages workflow** `pages.yml` (manual `workflow_dispatch`, `configure-pages@v5`, `upload-pages-artifact@v3`, `deploy-pages@v4`) | host `docs/` | free static hosting, download cards | manual trigger; placeholders must be sed-filled; no link check |
| **`gh` CLI** (planned in TODO) | repo create, Pages enable, release verify | scriptable | not yet run; no git repo exists here yet |
| **No `.git` repo currently** | — | — | checkpoints/trial/rollback cannot work until `git init` or clone |

### Claude Code workspace scaffolding (`.claude/`, `CLAUDE.md`, `DELEGATE.md`, `PLAN.md`)

| Item | Used for | Pros | Cons |
|------|----------|------|------|
| **`CLAUDE.md`** | commands, folder map, hard rules, self-correction list | gives Claude context cheaply | must be kept under ~750 words and in sync |
| **`.claude/settings.json` + hooks** (`guard-bash.sh`, `js-check.sh`) | block `rm -rf`, `git push --force`, `.env`, `data/.token`; `node --check` after edits; run tests on Stop | automatic guardrails for Claude sessions | **hooks are bash** — may not run on Windows without Git Bash; not yet checked (TODO) |
| **`.claude/commands`** (`commit-push-pr.md`, `fix-issue.md`) | reusable slash commands | less typing | project-specific, needs upkeep |
| **`.claude/agents`** (`code-reviewer.md` read-only, `test-runner.md`) | subagent presets | separation of read-only review | markdown only, no enforcement beyond description |
| **`DELEGATE.md` / `PLAN.md`** | when/how to hand work to the AI agent; token-saving plan | clear delegation boundary | plan items (eval suite, `--diff`, cost log) not built yet |

### Helper scripts

| Script | Purpose | Pros | Cons |
|--------|---------|------|------|
| `cli.js` | headless `run` (JSON out, `--provider`, `--dir`, `--diff` planned) | scriptable, Claude can delegate | real-website paths untested (PLAN.md) |
| `doctor.js` | diagnose environment/connection | quick health check | small (794 B) |
| `bench.js` | benchmark fixed tasks per model (pass rate, loops, time) | measurable "competent" | first version, not tried |
| `handoff.js` | summary for a fresh chat | cheap context reset | first version |
| `selftest.js` | offline demo after updates | catches broken installs | covers demo only |
| `scratch-server-v1.js.bak`, `sandbox/` | old server backup, sample project (`live1` calc GUI + tests) | test fixture | `.bak` clutter; `sandbox` is committed noise |

---

## 4. Things found that are missing / worth adding

Running list — append new finds here.

| # | Gap | Why it matters | Pros of adding | Cons / cost |
|---|-----|----------------|----------------|-------------|
| 1 | **No git repo** (`git init` + first commit) | checkpoints, trial, rollback, GitHub release all depend on it; no history to diff "recent changes" | unlocks 4 features + real change tracking | one-time setup; decide what to ignore (`.env`, `data/`, `browser-profile/`, `node_modules`) |
| 2 | **No CI test workflow** | regressions reach tags; 150 tests only run locally | catch failures before release | ~15 lines YAML; runner minutes |
| 3 | **No LICENSE file** | public repo without license = all rights reserved; users can't legally reuse | clarity for public release | pick a license (MIT fits vendored MIT code) |
| 4 | **No code signing / notarization** | Windows SmartScreen and macOS Gatekeeper block unsigned apps | fewer install warnings | certificates cost money; mac notarization needs Apple Developer account |
| 5 | **No auto-update** (`electron-updater`) | users must re-download each release | smoother updates | adds dependency (needs approval), signing, update server |
| 6 | **No linter/formatter** (ESLint/Prettier or `node --test`) | 89 KB HTML, 48 KB server, 30 KB tools file — style drift and dead code | catches unused vars, consistent style | new dependency or config; must ask before installing |
| 7 | **No type checking** (JSDoc `// @ts-check` or TS) | string protocol + many modules = silent breakage risk | cheap partial safety with `@ts-check`, no build | full TS = build step, big change |
| 8 | **Safety is pattern-based, not a sandbox** | documented limit; prompt injection + shell can escape folder jail | real isolation (Windows Sandbox / Job Object / Docker / restricted token) for untrusted tasks | complexity, platform-specific, slower; Docker = dependency |
| 9 | **Claude hooks are bash scripts** | may silently not run on Windows | PowerShell variants or `node` hooks cross-platform | duplicate logic or Node rewrite |
| 10 | **No cost/token meter wired to CLI** (`PLAN.md` item 4) | "Claude tokens saved" is guessed | proves delegation saves money | needs char counting per provider; estimate only |
| 11 | **One-action-at-a-time for all models?** (currently small models only) | big models batch and can fail mid-batch | fewer wasted steps | slower for capable models; make it a toggle |
| 12 | **`ico`/assets still named `deepseek-agent`** | rename incomplete in assets | consistency | trivial rename; shortcut installer paths may reference it |
| 13 | **Stale `scratch-server-v1.js.bak`** (31 KB) | clutter, confusion | cleaner repo | check nothing imports it first |
| 14 | **Single 89 KB `public/index.html`** | hard to edit and test | split into `app.js`/`style.css` or at least sections | more files to serve; risk of breaking offline cache list in `sw.js` |
| 15 | **Automation delays (3–60 s) not built** | TODO notes deepseek may flag bot behaviour | reduces detection risk | slows every step; timing is a guess; must be configurable |
| 16 | **No screenshot/vision input** | models that read images can debug UI | much better for GUI work | needs image capture tool + vision-capable model; privacy |
| 17 | **Device sync only by manual JSON file** | phone↔PC switch is clunky | git-based or LAN sync on request (TODO) | conflict handling, security |
| 18 | **No rate-limit / daily-cap handling** | free tiers cut off mid-task | graceful fallback to local model (TODO) | provider-specific parsing |
| 19 | **Secrets: no `.env` ever read, but API key field planned** | API preset will need key storage | Windows Credential Manager / DPAPI or `data/`-style protected file | key handling is high risk; never log/print |
| 20 | **No structured logging** | debugging live runs means reading console | JSON-lines audit already exists (`store.audit`) — extend it | small effort |
| 21 | **Mobile untested on a real device / Termux** | PWA, pairing, Termux resume are guesses | catch Android-kill, SW cache bugs | needs a phone; time |
| 22 | **`vendor/` qrcode copy has no version note** | future update unclear | add source/commit to a `vendor/README` | trivial |
| 23 | **Bench/eval suite not built** (`eval/` 8 tasks in PLAN.md v2.1) | "competent" is not a number | pass rate per model guides delegation | writing good tasks takes time |
| 24 | ~~Contrast not measured~~ **Fixed** 2026-12-23 | measured all token pairs; light `--ok` 4.37→`#0d6f48` (5.44), `--warn` 4.44→`#8a5708` (5.34); all pairs ≥4.6:1 | AA pass | rerun check if tokens change |
| 25 | ~~Touch targets too small~~ **Fixed** 2026-12-23 | `button.sm`/`.crow button` min 40px on phones | fewer mis-taps | — |
| 26 | ~~Modal focus trap / Escape / skip link~~ **Fixed** 2026-12-23 | focus trap, Escape closes modal/ask/sidebar, focus restore, skip-to-composer link | WCAG 2.4.3, 2.1.2, 2.4.1 | test with keyboard |
| 27 | **UI/UX playbook not in the agent's loop** (now added: `skills/ui-ux-review`) | agent built UI from habit, not from principles | repeatable design checks, agent self-reviews UI work | skill is markdown; agent must load it or be asked |

---

## 5. UI/UX design principles (sources) and where they are applied

Sources used for the 2026-12-23 UI overhaul: NN/g 10 usability heuristics, Laws of UX (Fitts, Hick, Jakob, Miller, Tesler), WCAG 2.2 AA, Material accessibility (48dp touch targets). The same list is a built-in agent skill: `skills/ui-ux-review/SKILL.md`.

| Principle | Applied in the UI | Gap / next |
|---|---|---|
| Visibility of status (NN/g 1) | status pill (colour + text), now-bar, card badges, toast `role=status`, reconnect banner | — |
| Consistency (NN/g 4) | one accent, one radius/spacing scale, segmented control, single primary button per card | — |
| Minimalist design (NN/g 8) | calmer panels, fewer borders, clear header/feed/composer hierarchy | — |
| Recognition over recall (NN/g 6) | plain-word action lines, hints, labelled inputs | — |
| Error prevention (NN/g 5) | sticky approval bar, big Allow/Deny, plain-language error notes | modal focus trap, Escape close |
| Fitts / target size | 40px buttons on mobile, sticky approvals, wider composer | `.sm` buttons and ✕ still ~26px |
| Hick's law | Allow is the only filled button; sidebar in 4 groups | — |
| Jakob's law | chat layout, bottom composer | — |
| Focus visible (WCAG 2.4.7) | `:focus-visible`, `:focus-within` on composer | skip link missing |
| Reduced motion (WCAG 2.3.3) | `prefers-reduced-motion` | — |
| Contrast (WCAG 1.4.3) | token-based colours, rewritten light theme | **not measured** — verify ratios |
| Modal/keyboard (WCAG 2.4.3) | — | focus trap + Escape |

## 6. How to append new finds

Add a row to section 4 with: what's missing, why it matters, pros, cons/cost. Update section 3 if a new tool/tech is adopted, and section 1/2 when changes land.
