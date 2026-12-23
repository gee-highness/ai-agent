#!/usr/bin/env node
'use strict';
// Headless mode: hand AI a task, get a structured result. Used by scripts and by Claude Code to delegate work.
//   node cli.js run "task" --dir D:\proj --data-ok          (AI website, uses your login + your data)
//   node cli.js run "task" --provider mock                    (offline demo)
//   node cli.js run "task" --provider bridge --bridge-url http://127.0.0.1:3000/v1
// Exit codes: 0 finished, 1 failed or stopped, 2 usage error, 3 timed out.
const { spawn } = require('child_process');
const path = require('path');

const argv = process.argv.slice(2);
const cmd = argv[0];
const flags = {}, pos = [];
for (let i = 1; i < argv.length; i++) {
  const a = argv[i];
  if (a.startsWith('--')) { const k = a.slice(2); const nx = argv[i + 1]; if (nx !== undefined && !nx.startsWith('--') && !['data-ok', 'think', 'search', 'allow-risky', 'quiet', 'ask', 'diff'].includes(k)) { flags[k] = nx; i++; } else flags[k] = true; }
  else pos.push(a);
}
const PORT = +(flags.port || process.env.PORT || 4317);
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const T0 = Date.now(); const log = (...a) => { if (!flags.quiet) console.error('[' + String(Math.round((Date.now() - T0) / 1000)).padStart(3) + 's]', ...a); };

function usage(code) {
  console.error(`Usage:
  node cli.js run "<task>" [--dir <folder>] [--provider web|mock|bridge|ollama] [--data-ok]
                           [--mode auto|ask] [--think] [--search] [--max-steps N] [--timeout seconds]
                           [--out result.json] [--diff] [--allow-risky] [--bridge-url URL] [--port N] [--quiet]
  --provider ollama   a free local model through Ollama (no internet, no account; --model NAME)
  --diff        include a unified diff of every file the task changed (cheap for a reviewer to read)
  --data-ok     required for the AI website: you confirm it may use your internet data and AI login
  --allow-risky approve commands the safety layer flags (network, destructive, outside folder). Default: deny them.`);
  process.exit(code);
}

async function ensureServer() {
  const up = async () => { try { return (await fetch(BASE + '/')).ok; } catch { return false; } };
  if (await up()) return;
  log(`Starting AI Agent on port ${PORT}...`);
  const p = spawn(process.execPath, [path.join(__dirname, 'server.js')], { cwd: __dirname, env: { ...process.env, PORT: String(PORT) }, detached: true, stdio: 'ignore', windowsHide: true });
  p.unref();
  for (let i = 0; i < 40; i++) { await sleep(250); if (await up()) return; }
  throw new Error('Could not start the server');
}

async function run() {
  const task = pos.join(' ').trim();
  if (!task) usage(2);
  const kind = { web: 'deepseek-web', mock: 'mock', bridge: 'openai', ollama: 'openai', manual: 'manual' }[flags.provider || 'web'];
  if (!kind) usage(2);
  if (kind === 'deepseek-web' && !flags['data-ok']) {
    console.error('Refusing to use the AI website without --data-ok (it uses internet data and your AI login).'); process.exit(2);
  }
  const t0 = Date.now(), timeout = (+flags.timeout || 900) * 1000;
  await ensureServer();
  const html = await (await fetch(BASE + '/')).text();
  const TOKEN = (html.match(/const TOKEN='([0-9a-f]+)'/) || [])[1];
  if (!TOKEN) throw new Error('Could not read the session token from the server');
  let SID_ = null;
  const post = async (p, b) => { const r = await fetch(BASE + '/api/' + p, { method: 'POST', headers: { 'x-token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(SID_ && p !== 'start' ? { sid: SID_, ...(b || {}) } : (b || {})) }); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || r.status); return j; };

  const res = { ok: false, summary: '', steps: 0, commands: [], filesChanged: [], errors: [], denied: [], questions: [], redactions: 0, chars: { sent: 0, recv: 0 } };
  const actions = {}; let started = false, sawRunning = false, finished = false, doneText = null;

  const sse = await fetch(`${BASE}/events?token=${TOKEN}`);
  const reader = sse.body.getReader(), dec = new TextDecoder(); let buf = '';
  const events = [];
  (async () => { for (;;) { const { done, value } = await reader.read().catch(() => ({ done: true })); if (done) break; buf += dec.decode(value); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const c = buf.slice(0, i); buf = buf.slice(i + 2); if (c.startsWith('data: ')) { try { events.push(JSON.parse(c.slice(6))); } catch {} } } } })();
  await sleep(300); events.length = 0;                              // ignore replay of any previous session

  const startBody = { task, workdir: path.resolve(flags.dir || process.cwd()), mode: flags.ask ? 'ask' : (flags.mode || 'auto'), maxSteps: +flags['max-steps'] || 25, think: !!flags.think, search: !!flags.search,
    provider: kind === 'openai' ? { kind, baseUrl: flags['bridge-url'] || (flags.provider === 'ollama' ? 'http://127.0.0.1:11434/v1' : 'http://127.0.0.1:3000/v1'), model: flags.model || (flags.provider === 'ollama' ? 'qwen2.5-coder' : undefined) } : { kind } };
  const st0 = await post('start', startBody); started = true; const SID = st0 && st0.id; SID_ = SID;
  log(`Task started (${kind}) in ${startBody.workdir}`);

  let idx = 0;
  while (!finished) {
    if (Date.now() - t0 > timeout) { await post('stop').catch(() => {}); res.errors.push(`Timed out after ${timeout / 1000}s`); res.timedOut = true; break; }
    while (idx < events.length) {
      const e = events[idx++]; if (e.sid && SID && e.sid !== SID) continue;   // other open tasks
      if (e.type === 'status') { if (e.status === 'running') sawRunning = true; else if (e.status === 'idle' && sawRunning) finished = true; }
      else if (e.type === 'action') { res.steps++; actions[e.id] = { kind: e.kind, detail: e.detail }; log(`  [${e.kind}] ${String(e.detail).split('\n')[0].slice(0, 100)}`); }
      else if (e.type === 'result') { const a = actions[e.id]; if (a && a.kind === 'run') res.commands.push({ cmd: a.detail, ok: e.ok, exit: e.code }); if (!e.ok) log(`    -> failed (${e.summary})`); }
      else if (e.type === 'changes') for (const f of e.files) res.filesChanged.push({ path: f.path, kind: f.kind });
      else if (e.type === 'approval') {
        const a = actions[e.id] || {};
        if (flags['allow-risky']) { await post('approve', { id: e.id, allow: true }); log(`    approved risky: ${e.risk}`); }
        else { await post('approve', { id: e.id, allow: false }); res.denied.push({ detail: a.detail, risk: e.risk }); log(`    DENIED (needs a human): ${e.risk}`); }
      }
      else if (e.type === 'question') { res.questions.push(e.text); await post('answer', { id: e.id, text: 'No human is available right now. Make the most reasonable choice yourself and continue.' }); log(`  [ask] ${e.text.slice(0, 100)} (auto-answered)`); }
      else if (e.type === 'login_needed') log('  Waiting for you to sign in to AI in the browser window...');
      else if (e.type === 'blocked') log(`  AI page says: ${e.reason}`);
      else if (e.type === 'redacted') res.redactions += e.count;
      else if (e.type === 'ledger' && e.io) { res.chars = { sent: e.io.sent, recv: e.io.recv }; res.timingMs = e.io.timing; }
      else if (e.type === 'error') { res.errors.push(e.text); log(`  ERROR: ${e.text}`); }
      else if (e.type === 'done') { doneText = e.text; log(`  DONE: ${e.text.slice(0, 160)}`); }
      else if (e.type === 'session') res.sessionId = e.id;
    }
    await sleep(200);
  }
  await sleep(300);
  // drain
  for (; idx < events.length; idx++) { const e = events[idx]; if (e.type === 'ledger' && e.io) res.chars = { sent: e.io.sent, recv: e.io.recv }; if (e.type === 'done') doneText = e.text; if (e.type === 'error') res.errors.push(e.text); }
  res.ok = doneText != null && !res.timedOut; res.summary = doneText || '';
  res.workdir = startBody.workdir; res.seconds = Math.round((Date.now() - t0) / 1000);
  const byPath = new Map(); for (const f of res.filesChanged) byPath.set(f.path, f); res.filesChanged = [...byPath.values()];
  if (flags.diff) { try { res.diffs = (await post('diff')).diffs; } catch {} }
  const out = JSON.stringify(res, null, 2);
  if (flags.out) require('fs').writeFileSync(flags.out, out);
  console.log(out);
  try { reader.cancel(); } catch {}
  process.exit(res.timedOut ? 3 : res.ok ? 0 : 1);
}

if (cmd === 'run') run().catch(e => { console.error('Error: ' + e.message); process.exit(1); });
else if (cmd === 'status') fetch(BASE + '/').then(r => { console.log(r.ok ? 'server running' : 'server error'); process.exit(r.ok ? 0 : 1); }).catch(() => { console.log('server not running'); process.exit(1); });
else usage(cmd ? 2 : 0);
