# AI Agent — TODO

## Done (this session)
- [x] Relax /api/bridge-models guard to accept *.trycloudflare.com / ngrok / loca.lt
- [x] Fix sync() so Ollama default does not overwrite a typed Server URL
- [x] Add withInstructions() patch to server.js (prepends AGENT_INSTRUCTIONS.md for localhost + trycloudflare)
- [x] Create -jarvis model tag with SYSTEM attached
- [x] Colab tunnel fixed with --http-host-header 127.0.0.1:11434 --protocol http2
- [x] Write AGENT_INSTRUCTIONS.md (compressed 5-phase Jarvis workflow)
- [x] 132 offline tests pass

## Rename: DeepSeek Agent -> AI Agent
- [x] public/index.html: title, sidebar h1, empty() heading, document.title, notification title, export filename -> ai-agent-task.md
- [x] server.js: /api/export Content-Disposition filename + markdown heading, startup log line
- [x] cli.js: usage banner
- [x] README.md: title + first paragraph
- [x] desktop/package.json: name, productName, appId, artifactName
- [x] RELEASE_NOTES.md heading
- [x] docs/index.html title + h1, docs/notebooklm-guide.html wording
- [x] Verify: Select-String 'DeepSeek Agent' returns nothing; node test/all.js green

## Claude workspace scaffolding (committed)
- [x] CLAUDE.md (under 750 words): commands, folder map, hard rules, self-correction list
- [x] .claude/settings.json: PostToolUse js-check, PreToolUse guard-bash, Stop node test/all.js
- [x] .claude/hooks/guard-bash.sh (exit 2 on rm -rf, git push --force, .env, data/.token)
- [x] .claude/hooks/js-check.sh (node --check on Edit|Write)
- [x] .claude/commands/commit-push-pr.md
- [x] .claude/commands/fix-issue.md
- [x] .claude/agents/code-reviewer.md (read-only)
- [x] .claude/agents/test-runner.md
- [x] .gitignore: settings.local.json, desktop/node_modules/, desktop/dist/, staged payload copies

## Desktop app (Electron)
- [x] desktop/package.json: name ai-agent-desktop, productName AI Agent, appId com.aiagent.desktop, artifactName AI-Agent-${version}-${os}-${arch}.${ext}, asar false, targets win nsis+portable / mac dmg+zip / linux AppImage+deb
- [x] desktop/main.js: single-instance lock, copy payload to userData/runtime-<version>, spawn server with ELECTRON_RUN_AS_NODE=1, wait for 4317, BrowserWindow 1320x880 sandboxed, tray, kill on quit
- [ ] Verify: launch with no Node installed, browse http://127.0.0.1:4317, quit kills the server

## Colab block (already working)
- [x] GPU guard, model ladder, serve-before-pull, zstd preflight, -jarvis tag, tunnel flags, edge verify, keep-alive
- [x] Add to docs/colab-ollama-tunnel.py (the compressed instructions version)
- [x] Update docs/colab-gpu-guide.html: step 2 = switch to T4 GPU, !nvidia-smi, script in details, connect steps, troubleshooting (No GPU, Name or service not known, fetch failed, Unexpected non-whitespace character, 403 from tunnel, free Colab disconnects)

## NotebookLM guide + docs
- [x] docs/notebooklm-guide.html: export (ai-agent-task.md) -> upload at notebooklm.google.com -> ask grounded questions; one notebook per project; never upload secrets; it is a reading aid, not an executor
- [x] docs/index.html: three cards (desktop download, Colab guide, NotebookLM guide), data-repo="/releases/latest" filled from Pages URL
- [x] docs/style.css

## GitHub Actions + release
- [x] .github/workflows/desktop-release.yml: tag v*, matrix win/linux/mac, stage payload, electron-builder, fill __PAGES_URL__, gh release create/upload --clobber
- [x] .github/workflows/pages.yml: configure-pages@v5 -> upload-pages-artifact@v3 path docs -> deploy-pages@v4
- [x] RELEASE_NOTES.md: AI Agent v0.1.0, asset names, guide links, T4 quick steps
- [ ] gh repo create ai-agent --public --source=. --remote=origin --push
- [ ] Enable Pages: gh api -X POST repos/$OWNER/$REPO/pages -f build_type=workflow
- [ ] gh workflow run pages.yml; gh run watch
- [ ] git tag v0.1.0; git push origin v0.1.0; gh run watch
- [ ] Verify: gh release view v0.1.0 shows exe/dmg/AppImage + colab-ollama-tunnel.py + guides; gh api repos/$OWNER/$REPO/pages --jq '.html_url, .build_type'

## Local Ollama (primary)
- [ ] winget install Ollama.Ollama
- [ ] ollama pull qwen2.5-coder:14b
- [ ] Write Modelfile.jarvis with SYSTEM from AGENT_INSTRUCTIONS.md; ollama create qwen2.5-coder:14b-jarvis -f Modelfile.jarvis
- [ ] Connect app: Free local model -> http://127.0.0.1:11434/v1 -> qwen2.5-coder:14b-jarvis -> Find installed models -> send task, reply starts with "Sir"

## NotebookLM review (before tagging v0.1.0)
- [ ] Upload sources (server.js, cli.js, lib/*.js, public/index.html, AGENT_INSTRUCTIONS.md, RELEASE_NOTES.md, docs/colab-gpu-guide.html, docs/notebooklm-guide.html, colab cell)
- [ ] Run the audit prompt: rename audit, Colab block review, desktop wrapper review, hooks review, test plan, executor brief

## Tests and verification (every phase)
- [x] node test/all.js stays at 132 passed
- [x] Rename does not break any test
- [ ] Desktop start/quit leaves no orphan node or electron process
- [ ] Tunnel URL answers /api/tags with 200 from the PC
- [ ] Agent reply starts with "Sir" (proves withInstructions patch is active)

- [ ] Automation (3-60s delays so deepseek doesnt realise agent is bot)

## Done: mobile and UI (tests pass; not tried on a device)
- [x] One Copy/Paste/Send button, repeated-reply warning, runs-on label
- [x] Phones cannot approve flagged commands; Termux start script
- [x] Toasts, saved draft, growing message box, Latest button, focus styles, reduced motion
- [ ] Try on a phone, in Termux, in a desktop browser and as a desktop app
- [ ] Check the Claude hooks run; docs Colab card and release-note links

## Next: smarter agent for small models (lib/director.js)
- [ ] Detect model size, with a manual switch; set num_ctx and low temperature
- [ ] One short prompt for local models, one action per reply (partly: one-action rule for small models only)
- [ ] Editable plan of small steps, fresh context per step (first version written; not tried by hand)
- [ ] App runs the check after each edit; a step passes only when the check does (partly: command in .dsagent/check.txt runs after edits; a failing check does not block a second done)
- [x] Loop breaker: stop repeats, undo the step, retry, then ask 
- [x] Forgiving edits that show the closest match on failure
- [x] Fake looping model tests

## Then: code awareness and trust
- [ ] Repo map that picks files and tests for each step (first version written; not tried by hand)
- [ ] Git checkpoint per task and a replay timeline with rollback (first version written; not tried by hand)
- [ ] Benchmark of fixed tasks per model: pass rate, loops, time (first version written; not tried by hand)
- [ ] Explain-before-approve in plain English

## Later: futuristic layer
- [ ] Lessons learned per project, shown for approval before saving (first version written; not tried by hand)
- [ ] Live task map with progress per step
- [ ] Voice input and spoken summaries (first version written; not tried by hand)
- [ ] Stuck-step brief to paste by hand into a stronger AI, answer pasted back
- [ ] Screenshot of the app under test, for models that read images
- [ ] Hand a task between computer and phone through git, on request

## Backlog: copy and paste
- [ ] Share a reply into the installed app from the phone (first version written; not tried by hand)
- [ ] Split long results into numbered parts with size counts (first version written; not tried by hand)
- [ ] Compact mode: only errors, changed lines and requested ranges (first version written; not tried by hand)
- [ ] Ask the model to batch safe reads and searches (chat website only) (first version written; not tried by hand)
- [ ] Handoff summary for a fresh chat (first version written; not tried by hand)
- [ ] Repair button that copies a "fix your format" message (first version written; not tried by hand)
- [ ] Message preview with trimming before copying (first version written; not tried by hand)
- [ ] Pastes used, characters sent and an estimate before a task

## Backlog: control and safety
- [ ] Plain preview of everything a reply will do before it runs (first version written; not tried by hand)
- [ ] Trial branch to accept or discard a whole task
- [ ] Protected files list (first version written; not tried by hand)
- [ ] Approval profiles: read-only, edit files, run tests (first version written; not tried by hand)
- [ ] App lock PIN on the phone
- [ ] Device manager: list and remove single phones (first version written; not tried by hand)

## Backlog: comfort and understanding
- [ ] File browser to tick files for the next message (first version written; not tried by hand)
- [ ] Search across project and past tasks (first version written; not tried by hand)
- [ ] "Where did we leave off?" card (first version written; not tried by hand)
- [ ] Attach screenshot or error text
- [ ] Playbook picker for bugs, reviews, tests and features (first version written; not tried by hand)
- [ ] One-tap answers to the agent's questions (first version written; not tried by hand)
- [ ] Snippet shelf and saved prompts (first version written; not tried by hand)
- [ ] Project cards with notes, test command and rules
- [ ] Task templates and queue improvements
- [ ] Read replies aloud (first version written; not tried by hand)
- [ ] Session report: files, tests, time (first version written; not tried by hand)
- [ ] Tablet layout with chat and diff side by side (first version written; not tried by hand)
- [ ] Offline access to history and diffs on the phone
- [ ] Switch between light and dark (first version written; not tried by hand)

## Backlog: Termux and devices
- [ ] Setup checker that says what is missing (first version written; not tried by hand)
- [ ] Keep running and resume cleanly when Android stops the app
- [ ] Battery and storage warning before long commands
- [ ] Home screen shortcut with Termux:Widget (first version written; not tried by hand)
- [ ] Export and import tasks between phone and computer
- [ ] Switch a task between devices
- [ ] Secure access away from home (private network or tunnel), after local Wi-Fi works
- [ ] Self-test with the offline demo after updates

## Backlog: model connections
- [ ] Clipboard watching so copy and paste needs no app switching (you still send)
- [ ] API key field and official API preset (first version written; not tried by hand)
- [ ] Respect rate limits, show the daily cap, fall back to a local model (first version written; not tried by hand)
- [ ] Warn before sending private data to a free tier that trains on it (first version written; not tried by hand)
