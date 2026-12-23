'use strict';
// AI Agent - a Claude-Code-style agent loop for AI (website login, copy/paste, or any OpenAI-compatible bridge).
// No dependencies. Binds to 127.0.0.1 only. Run: node server.js
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const { SYSTEM, parseActions, proseOf } = require('./lib/protocol');
const { makeMatcher, redact, NOISE_DIRS } = require('./lib/safety');
const { Tracker } = require('./lib/tracker');
const L = require('./lib/ledger');
const store = require('./lib/store');
const { makeTools } = require('./lib/tools');
const web = require('./lib/webprovider');
const { unifiedDiff } = require('./lib/diff');
const PLATFORM = require('./lib/platform');

const PORT = +process.env.PORT || 4318, HOST = '127.0.0.1';
const TOKEN = crypto.randomBytes(16).toString('hex');   // blocks other web pages from driving this server
store.writeToken(TOKEN);                                 // local CLI reads it from data/.token

const { AsyncLocalStorage } = require('async_hooks');
const als = new AsyncLocalStorage();   // which task the running code belongs to, so events and tools stay with their task
const sessions = new Map();            // open tasks, all of which can run at the same time
let FOCUS = null;                      // default task for clients that do not name one
const MAX_OPEN = 8;
const cur = () => als.getStore() || FOCUS;
const clients = new Set();

function emitLive(ev) { const line = `data: ${JSON.stringify(ev)}\n\n`; for (const c of clients) c.write(line); }   // not logged/replayed
const LIVE_TYPES = new Set(['status', 'session', 'approval', 'approved', 'question', 'answered', 'manual_request', 'done', 'closed', 'error']);
let liveTimer = null;
function liveList() { return [...sessions.values()].map(s => ({ id: s.id, title: s.title || '(new task)', workdir: s.workdir, status: s.status, attn: s.pending.size > 0 || s.questions.size > 0 || !!s.manualWait, provider: s.provider.kind, focus: s === FOCUS })); }
function pushLive() { if (liveTimer) return; liveTimer = setTimeout(() => { liveTimer = null; emitLive({ type: 'live', sessions: liveList() }); }, 60); }
function emit(ev) {
  ev.t = Date.now(); const s = als.getStore() || FOCUS;
  if (s) { ev.sid = s.id; s.log.push(ev); }
  emitLive(ev); if (LIVE_TYPES.has(ev.type)) pushLive();
}
const inSession = (s, fn) => als.run(s, fn);
const tools = makeTools({ emit, audit: store.audit });
try { const n = store.purgeTestSessions(); if (n) console.log(`removed ${n} leftover test sessions`); } catch {}
const webp = web.create({ emit });
const pushLedger = s => emitLive({ ...L.ledgerFor(s), sid: s && s.id });

// ---------- messages (everything sent off-machine is redacted first) ----------
function push(s, role, content) {
  if (role === 'user') {
    const r = redact(content); content = r.text;
    if (r.count) { s.redactions = (s.redactions || 0) + r.count; emit({ type: 'redacted', count: r.count, kinds: r.kinds }); }
    s.sent += content.length;
  }
  s.messages.push({ role, content });
}

// ---------- model providers ----------
let webOwner = null;   // which task the shared AI chat window currently holds

// Prepend AGENT_INSTRUCTIONS.md to the system message for every provider.
// Applied once at the top of askModel(); the extra call in the OpenAI
// branch is a no-op because withInstructions() is idempotent.
let _AI = null;
function withInstructions(s) {
  if (_AI === null) {
    try { _AI = fs.readFileSync(path.join(__dirname, 'AGENT_INSTRUCTIONS.md'), 'utf8').trim(); }
    catch { _AI = ''; }
  }
  if (!_AI || !PLATFORM.IS_WIN || s.small) return s.messages;   // written for Windows PowerShell
  // The app's own prompt already lists the actions and rules, so only the extra sections are added
  const cut = _AI.indexOf('ASK DISCIPLINE');
  const ai = cut > 0 ? _AI.slice(cut) : ['manual', 'deepseek-web'].includes(s.provider.kind) ? _AI
    : _AI.replace(/; put ALL action tags inside ONE fenced block[^)]*/, '').replace(/\r?\n- IMPORTANT \(chat website formatting\)[\s\S]*?outside the block\./, '');
  const f = s.messages[0];
  if (f && f.role === 'system' && f.content.includes(ai)) return s.messages;
  return f && f.role === 'system'
    ? [{ role: 'system', content: f.content + '\n\n' + ai }, ...s.messages.slice(1)]
    : [{ role: 'system', content: ai }, ...s.messages];
}

async function askModel(s) {
  const p = s.provider;
  s.messages = withInstructions(s);
  if (p.kind === 'mock') return mockReply(s);
  if (p.kind === 'deepseek-web') {
    if (webOwner && webOwner !== s.id && s.webStarted && !s.resync) s.resync = 'the AI chat window was used by another task in between';
    webOwner = s.id; return webp.ask(s);
  }
  if (p.kind === 'manual') {
    const first = !s.manualStarted; s.manualStarted = true;
    const reason = !first && s.resync; s.resync = null;
    if (reason) { s.ctx.resyncs++; emit({ type: 'context_resync', reason }); }
    const prompt = first ? s.messages.map(m => m.role === 'system' ? m.content : '\n\n' + m.content).join('') : reason ? L.resyncPrompt(s, reason) : s.messages[s.messages.length - 1].content;
    s.manualStep = (s.manualStep || 0) + 1;
    s.manualChars = (s.manualChars || 0) + prompt.length;
    emit({ type: 'manual_request', prompt, first: first || !!reason, step: s.manualStep, total: s.manualChars, chars: prompt.length, reason: reason || null });
    return new Promise((res, rej) => { s.manualWait = { res, rej }; });
  }
  // OpenAI-compatible (e.g. a local AI bridge)
  const url = p.baseUrl.replace(/\/+$/, '') + '/chat/completions';
  const r = await fetch(url, {
    method: 'POST', signal: s.abort.signal,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (p.apiKey || 'local') },
    body: JSON.stringify({ model: p.model || 'deepseek-chat', messages: require('./lib/profile').fit(withInstructions(s), s.limits && s.limits.chars), stream: false, ...(s.limits && s.limits.local ? { temperature: 0.2 } : {}) })
  });
  if (r.status === 429) {   // wait once if the service says how long, then explain
    const wait = +r.headers.get('retry-after') || 0;
    if (wait > 0 && wait <= 60 && !s.waited) { s.waited = true; emit({ type: 'note', text: `The service asked to wait ${wait} s (rate limit).` }); await new Promise(res => setTimeout(res, wait * 1000)); if (s.abort.signal.aborted) throw new Error('Stopped by user'); return askModel(s); }
    throw new Error('Rate limit reached' + (wait ? ` (try again in ${wait} s)` : '') + '. You may have used up today’s allowance. Try later, or switch to a local model.');
  }
  s.waited = false;
  if (!r.ok) throw new Error(`Bridge returned ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const j = await r.json(); const txt = j.choices?.[0]?.message?.content;
  if (!txt) throw new Error('Bridge reply had no message content');
  return txt;
}

// Scripted offline model: exercises the whole loop (error recovery, edit, search, todo) with no internet.
function mockReply(s) {
  const n = s.messages.filter(m => m.role === 'assistant').length;
  const steps = [
    `Let me look at the folder first.\n<todo>\n- [ ] look around\n- [ ] recover from an error\n- [ ] write and edit a file\n</todo>\n<run>Get-ChildItem | Select-Object -First 5 Name</run>`,
    `Now I'll try a command that will fail, to show recovery.\n<run>Get-Foo -Bar</run>`,
    `That cmdlet doesn't exist. I'll use a real one instead.\n<run>Write-Output "recovered from the error"</run>`,
    `Writing a small file.\n<write path="agent-demo.txt">Hello from the demo agent.\nsecond line\n</write>`,
    `Editing it.\n<edit path="agent-demo.txt"><old>second line</old><new>edited line</new></edit>`,
    `<grep pattern="edited" glob="*.txt"/>`,
    `<read path="agent-demo.txt"/>`,
    `<run>Get-Content agent-demo.txt</run>`,
    `<done>Demo finished: ran a command, recovered from an error, wrote, edited, searched and read a file.</done>`
  ];
  return new Promise(r => setTimeout(() => r(steps[Math.min(n, steps.length - 1)]), 500));
}

// ---------- the agent loop ----------
const FAILED = 'The previous action failed, so the remaining actions in your reply were NOT run. Fix the problem and re-send them.';
function runAgent(s) { return als.run(s, () => runAgentInner(s)); }
async function runAgentInner(s) {
  s.status = 'running'; emit({ type: 'status', status: 'running' }); s.child = null;
  let noAction = 0, lastSig = '', same = 0, streakStart = 0;
  try {
    for (let step = 0; step < s.maxSteps; step++) {
      if (s.maxChars && s.sent + s.recv > s.maxChars) { emit({ type: 'error', text: `Data budget reached (${Math.round((s.sent + s.recv) / 1000)}k of ${Math.round(s.maxChars / 1000)}k characters). Raise the budget and send a message to continue.` }); break; }
      const tm = Date.now(); s.t = s.t || { model: 0, tools: 0, human: 0 };
      const reply = await askModel(s);
      s.t[s.provider.kind === 'manual' ? 'human' : 'model'] += Date.now() - tm;
      if (s.abort.signal.aborted) throw new Error('Stopped by user');
      s.recv += reply.length;
      s.messages.push({ role: 'assistant', content: reply });
      const prose = proseOf(reply); if (prose) emit({ type: 'assistant', text: prose });
      const { actions, incomplete } = parseActions(reply);
      if (!actions.length) {
        if (++noAction >= 3) { emit({ type: 'error', text: incomplete.length ? "AI's replies kept getting cut off before the action was complete. Stopped." : 'The model kept replying without any action tags. Stopped.' }); break; }
        push(s, 'user', L.withContext(s, incomplete.length
          ? `<result action="error" ok="false">Your reply was cut off: the <${incomplete[0]}> tag was never closed, so nothing was executed. Send that action again in full.</result>`
          : 'No action tag found. Reply with <run>, <write>, <edit>, <read>, <grep>, <glob>, <ask>, <todo> or <done> tags (not in code fences).', emit));
        continue;
      }
      noAction = 0;
      // Loop breaker: the same actions again and again (polling a background process is fine)
      const sig = actions.some(a => a.kind === 'bg' || a.kind === 'done') ? '' : JSON.stringify(actions);
      same = sig && sig === lastSig ? same + 1 : 1; lastSig = sig;
      if (same === 1) streakStart = s.counter;
      if (same >= 4) {
        const r = await tools.execAction(s, { kind: 'ask', text: 'The model keeps repeating the same actions. Type a hint to help it, or press Stop.' });
        if (s.abort.signal.aborted) throw new Error('Stopped by user');
        if (!r.ok) break;
        same = 0; lastSig = '';
        push(s, 'user', L.withContext(s, r.text + '\nThe repeated actions were not run. Follow the hint above.', emit));
        continue;
      }
      if (same === 3) {
        const undone = [];
        if (!actions.some(a => a.kind === 'run')) {
          for (let n = s.counter - 1; n >= streakStart; n--) {
            for (const ch of s.changes.get('a' + n) || []) { try { s.tracker.restore(ch); undone.push(ch.path); } catch {} }
            s.changes.delete('a' + n);
          }
        }
        const note = undone.length ? ' The file changes from those repeats were undone: ' + [...new Set(undone)].join(', ') + '.' : '';
        if (note) emit({ type: 'note', text: 'Loop detected.' + note });
        push(s, 'user', L.withContext(s, '<result action="error" ok="false">You have sent exactly these actions three times in a row, so they were not run again.' + note + ' Read the earlier results and try a different approach, or use <ask>.</result>', emit));
        continue;
      }
      const results = []; let finished = false, nudged = false, edited = false;
      // Project check: the command in .dsagent/check.txt runs after edits, through the normal approval path
      const check = async () => {
        if (!edited || s.mode === 'plan') return true;
        edited = false;
        let cmd = ''; try { cmd = fs.readFileSync(path.join(s.workdir, '.dsagent', 'check.txt'), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/)[0]; } catch {}
        if (!cmd || s.checkDenied === cmd) { s.checkFailed = false; return true; }
        const c = await tools.execAction(s, { kind: 'run', cmd, timeout: 300, bg: null, check: true });
        results.push(c.text);
        if (c.denied) s.checkDenied = cmd;
        s.checkFailed = !c.ok && !c.denied;
        if (!s.checkFailed) s.doneRefused = 0;
        return !s.checkFailed;
      };
      for (let i = 0; i < actions.length; i++) {
        const a = actions[i];
        if (a.kind === 'done') {
          if (s.checkFailed) edited = true;   // it may have been fixed by a command, so run it again
          if (!(await check())) {
            s.doneRefused = (s.doneRefused || 0) + 1;
            if (s.doneRefused < 3) {
              results.push('<result action="done" ok="false">The project check is still failing, so the task is not finished. Fix the cause shown above.</result>');
              nudged = true; break;
            }
            emit({ type: 'error', text: 'Finished with the project check still failing.' });
          }
          if (s.unverified && !s.doneNudged) {
            s.doneNudged = true; nudged = true;
            results.push('<result action="done" ok="false">You changed files but have not run anything successfully since. Verify first (run the tests or the script). If there is genuinely nothing to run, send <done> again and say so.</result>');
            break;
          }
          emit({ type: 'done', text: a.text }); finished = true; break;
        }
        if (a.kind === 'run' && !s.healthWarned) {
          const w = require('./lib/health').warnings(s.workdir);
          if (w.length) { s.healthWarned = true; emit({ type: 'note', text: w.join(' ') }); }
        }
        const r = await tools.execAction(s, a);
        results.push(r.text);
        if (r.ok && (a.kind === 'edit' || a.kind === 'write')) edited = true;
        if (s.abort.signal.aborted) throw new Error('Stopped by user');
        if (!r.ok && i < actions.length - 1) { const n = actions.length - 1 - i; results.push(`<result action="skipped" ok="false">${FAILED} (${n} action${n === 1 ? '' : 's'} skipped)</result>`); break; }
      }
      if (!finished) await check();
      if (incomplete.length && !finished) results.push(`<result action="error" ok="false">The end of your reply was cut off: the <${incomplete[0]}> tag was never closed, so it was not executed. Send it again in full.</result>`);
      if (finished) break;
      // A plan step counts only while the project check passes
      const before = new Set(s.doneSteps || []);
      if (s.checkFailed) {
        const early = s.todos.filter(t => t.done && !before.has(t.text));
        if (early.length) {
          early.forEach(t => { t.done = false; });
          emit({ type: 'todos', items: s.todos });
          results.push('<result action="todo" ok="false">The project check is failing, so these steps are not done yet: ' + early.map(t => t.text).join('; ') + '. Fix the cause, then tick them again.</result>');
        }
      }
      s.doneSteps = s.todos.filter(t => t.done).map(t => t.text);
      push(s, 'user', L.withContext(s, results.join('\n'), emit));
      // Small models: start each new plan step with a fresh context (system, task, plan, last results)
      const ticked = s.todos.filter(t => t.done).length;
      if (s.small && ticked > (s.ticked || 0) && s.messages.length > 3) {
        const plan = s.todos.map(t => (t.done ? '[x] ' : '[ ] ') + t.text).join('\n');
        s.messages = [s.messages[0], s.messages[1], { role: 'user', content: 'Earlier messages were cleared to save space. Read files again before editing them.\nPlan:\n' + plan + '\nLast results:\n' + s.messages[s.messages.length - 1].content }];
      }
      s.ticked = ticked;
      pushLedger(s); persist(s);
      if (step === s.maxSteps - 1 && !nudged) emit({ type: 'error', text: `Reached the ${s.maxSteps}-step limit. Send a message to continue.` });
    }
  } catch (e) { emit({ type: 'error', text: e.name === 'AbortError' ? 'Stopped by user' : e.message }); }
  s.status = 'idle'; s.child = null; emit({ type: 'status', status: 'idle' });
  pushLedger(s); persist(s);
  if (!s.closed && !s.abort.signal.aborted && s.queue.length && s.log.some(e => e.type === 'done' && e.t > (s.lastSay || 0))) { const next = s.queue.shift(); emit({ type: 'queue', items: s.queue.slice() }); setTimeout(() => { try { say(next); } catch (e) { emit({ type: 'error', text: e.message }); } }, 800); }
}

// ---------- open tasks are remembered, so a restart (or a phone that reconnects) finds them again ----------
function persist(s) { store.saveSession(s, s.log); try { store.saveOpen([...sessions.keys()], FOCUS && FOCUS.id); } catch {} }

// ---------- remembered permissions ("always allow like this") live in the project folder ----------
function loadAllow(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, '.dsagent', 'allow.json'), 'utf8')).filter(x => typeof x === 'string'); } catch { return []; } }
function saveAllow(dir, set) { try { fs.mkdirSync(path.join(dir, '.dsagent'), { recursive: true }); fs.writeFileSync(path.join(dir, '.dsagent', 'allow.json'), JSON.stringify([...set].slice(0, 200), null, 1)); } catch {} }

// ---------- sessions ----------
function newSession(b, prev) {
  const workdir = path.resolve(b.workdir || process.cwd());
  if (!fs.existsSync(workdir) || !fs.statSync(workdir).isDirectory()) throw new Error('Working folder does not exist: ' + workdir);
  const matcher = makeMatcher(workdir), tracker = new Tracker(workdir, matcher, NOISE_DIRS).init();
  const kind = (b.provider || {}).kind || 'manual';
  const prof = require('./lib/profile').profile(b.provider || { kind });
  return {
    log: [], closed: false,
    id: new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14) + '-' + crypto.randomBytes(2).toString('hex'), created: Date.now(), title: '',
    workdir, cwd: workdir, mode: ['auto', 'plan'].includes(b.mode) ? b.mode : 'ask', queue: [], maxChars: +b.budget || 0, provider: b.provider || { kind: 'manual' },
    opts: { think: !!b.think, search: !!b.search }, compact: !!b.compact, autoEdit: !!b.autoEdit, limits: prof,
    maxSteps: Math.min(Math.max(+b.maxSteps || 25, 1), 100), status: 'idle', counter: 1, pending: new Map(), questions: new Map(), allow: new Set(loadAllow(workdir)),
    t: { model: 0, tools: 0, human: 0 }, abort: new AbortController(), child: null, bg: new Map(), manualWait: null, manualStarted: false,
    matcher, tracker, changes: new Map(), todos: [], unverified: false, doneNudged: false, sent: 0, recv: 0, redactions: 0,
    ctx: L.newCtx(prev ? prev.ctx : null), resync: null, firstSay: true,
    small: prof.size === 'small',
    messages: [{ role: 'system', content: (prof.size === 'small' ? require('./lib/shortprompt')(workdir) : SYSTEM(workdir, ['manual', 'deepseek-web'].includes(kind)))
      + (kind === 'openai' ? require('./lib/repomap').repoMap(workdir, b.task, matcher, NOISE_DIRS) : '') }]
  };
}
function checkRoom(kind) {
  if (sessions.size >= MAX_OPEN) {   // make room by closing the least recently used idle task (its history stays saved and can be reopened)
    const idle = [...sessions.values()].filter(x => x.status !== 'running' && x !== FOCUS && x.pending.size === 0 && !x.manualWait).sort((a, b) => (a.lastSay || a.created) - (b.lastSay || b.created))[0];
    if (!idle) throw new Error(`${MAX_OPEN} tasks are open and all are busy. Wait for one to finish, or close one (the × on its tab).`);
    closeSession(idle);
  }
  if (kind === 'deepseek-web' && [...sessions.values()].some(x => x.status === 'running' && x.provider.kind === 'deepseek-web')) throw new Error('The AI website can only work on one task at a time (it is one chat window). Wait for the other task, or use another connection for this one.');
}
function startSession(b) {
  checkRoom(((b.provider || {}).kind) || 'manual');
  const s = newSession(b, FOCUS && FOCUS.ctx.pending.length ? FOCUS : null);   // notes the user added before starting move to the new task
  if (FOCUS) FOCUS.ctx.pending = [];
  sessions.set(s.id, s); FOCUS = s; try { store.saveOpen([...sessions.keys()], s.id); } catch {}
  inSession(s, () => {
    emit({ type: 'session', id: s.id, workdir: s.workdir, mode: s.mode, provider: s.provider.kind });
    const cp = s.mode === 'plan' ? null : require('./lib/checkpoint').checkpoint(s.workdir, s.id);
    if (cp) emit({ type: 'note', text: `Git checkpoint saved (tracked files only): refs/agent/${s.id}. To restore one file: git restore --source=refs/agent/${s.id} -- <file>` });
    if (s.tracker.partial) emit({ type: 'note', text: 'This folder is large: undo tracking covers the first 5000 files only.' });
    say(b.task);
  });
  return s;
}
function say(text) {
  if (!cur()) throw new Error('No session');
  if (cur().status === 'running') throw new Error('Wait until the agent is idle');
  if (cur().provider.kind === 'deepseek-web') checkRoom('deepseek-web');
  text = String(text || '').trim(); if (!text) throw new Error('Message is empty');
  const sm = /^\/([a-z0-9-]+)\b\s*([\s\S]*)$/i.exec(text), sk = sm && require('./lib/skills').get(cur().workdir, sm[1]);
  if (sk) text = `Use the "${sk.name}" skill.${sm[2] ? ' Task: ' + sm[2] : ''}\n\n<skill name="${sk.name}">\n${sk.body.slice(0, require('./lib/skills').MAX_BODY)}\n</skill>`;
  cur().abort = new AbortController(); cur().doneNudged = false; cur().lastSay = Date.now();
  if (!cur().title) cur().title = text.slice(0, 70);
  let content = text;
  if (cur().firstSay) { cur().firstSay = false; const env = L.envSnapshot(cur()); content = env.text + '\n\n' + text; emit({ type: 'context_sent', items: env.items }); }
  push(cur(), 'user', L.withContext(cur(), content, emit));
  emit({ type: 'user', text }); pushLedger(cur());
  runAgent(cur());
}
function stop() {
  if (!cur()) return;
  cur().abort.abort();
  for (const [, p] of cur().pending) p.res(false); cur().pending.clear();
  for (const [, r] of cur().questions) r(null); cur().questions.clear();
  if (cur().manualWait) { cur().manualWait.rej(new Error('Stopped by user')); cur().manualWait = null; }
  tools.killTree(cur().child);
}
function resume(id, newDir, quiet) {
  if (sessions.has(id)) {
    const o = sessions.get(id);
    if (!fs.existsSync(o.workdir)) { if (!(newDir && fs.existsSync(newDir))) throw new Error('MISSING_FOLDER:' + o.workdir); closeSession(o); }
    else { FOCUS = o; return o; }
  }
  if (!quiet) checkRoom('manual');
  const j = store.loadSession(id);
  if (!fs.existsSync(j.workdir)) {
    if (newDir && fs.existsSync(newDir)) { j.log.push({ type: 'note', text: `The old folder (${j.workdir}) is gone. Continuing in ${newDir}. Earlier file paths may not exist here.`, t: Date.now() }); j.messages.push({ role: 'user', content: `Note: the working folder changed from ${j.workdir} to ${newDir}. Earlier files may not exist there.` }); j.workdir = newDir; }
    else throw new Error('MISSING_FOLDER:' + j.workdir);
  }
  const s = newSession({ workdir: j.workdir, mode: j.mode, provider: { kind: j.provider, baseUrl: j.baseUrl, model: j.model }, think: j.opts && j.opts.think, search: j.opts && j.opts.search }, null);
  s.id = j.id; s.created = j.created; s.title = j.title; s.todos = j.todos || []; s.firstSay = false;
  s.messages = j.messages; s.sent = (j.io && j.io.sent) || 0; s.recv = (j.io && j.io.recv) || 0;
  s.webStarted = true; s.manualStarted = true; s.resync = 'this task was resumed from a saved session';
  s.log = j.log; s.log.push({ type: 'note', text: 'Session resumed. AI will get the full history in a fresh chat with your next message.', t: Date.now(), sid: s.id });
  sessions.set(s.id, s); if (!quiet) FOCUS = s;
  inSession(s, () => { emit({ type: 'status', status: 'idle' }); emit({ type: 'todos', items: s.todos }); }); pushLedger(s);
  return s;
}
function closeSession(s) {
  if (!s) return;
  inSession(s, () => stop());
  tools.killAll(s); s.closed = true; persist(s); sessions.delete(s.id);
  if (FOCUS === s) FOCUS = [...sessions.values()].pop() || null;
  try { store.saveOpen([...sessions.keys()], FOCUS && FOCUS.id); } catch {}
  emitLive({ type: 'closed', sid: s.id }); pushLive();
}
function restoreOpen() {
  try { const o = store.loadOpen(); for (const id of o.ids || []) { try { resume(id, null, true); } catch {} } if (o.focus && sessions.has(o.focus)) FOCUS = sessions.get(o.focus); else FOCUS = [...sessions.values()].pop() || null; } catch {}
}

// ---------- http ----------
const RPORT = +process.env.REMOTE_PORT || PORT + 1;
const hostOk = (h, remote) => h === `127.0.0.1:${PORT}` || h === `localhost:${PORT}` || (remote && new RegExp(`^(\\d{1,3}(\\.\\d{1,3}){3}|[\\w-]+(\\.local)?):${RPORT}$`).test(h || ''));
function body(req) {
  return new Promise((res, rej) => {
    let d = ''; req.on('data', c => { d += c; if (d.length > 5e6) req.destroy(); });
    req.on('end', () => { try { res(d ? JSON.parse(d) : {}); } catch (e) { rej(e); } });
  });
}
const json = (res, code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };

// PWA files: public, contain nothing private (the app page itself needs the token and is never cached)
const STATIC = { '/manifest.webmanifest': 'application/manifest+json', '/sw.js': 'text/javascript', '/offline.html': 'text/html; charset=utf-8', '/icon-192.png': 'image/png', '/icon-512.png': 'image/png' };
function serveStatic(req, res, p) {
  try { const b = fs.readFileSync(path.join(__dirname, 'public', p.slice(1))); res.writeHead(200, { 'Content-Type': STATIC[p], 'Cache-Control': p === '/sw.js' ? 'no-cache' : 'max-age=3600', 'Service-Worker-Allowed': '/' }); res.end(b); }
  catch { res.writeHead(404); res.end(); }
}
const handler = async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (req.method === 'GET') { const t = sessions.get(u.searchParams.get('sid') || ''); if (t) als.enterWith(t); }
  if (!hostOk(req.headers.host, req.remote)) { res.writeHead(403); return res.end('bad host'); }
  if (req.remote && u.pathname === '/api/remote') { res.writeHead(403); return res.end('local only'); }
  if (req.method === 'GET' && STATIC[u.pathname]) return serveStatic(req, res, u.pathname);
  if (req.method === 'GET' && u.pathname === '/') {
    const html = fs.readFileSync(path.join(__dirname, 'public', 'index.html'), 'utf8').replace('__TOKEN__', TOKEN).replace('__PLATFORM__', JSON.stringify({ win: PLATFORM.IS_WIN, termux: PLATFORM.IS_TERMUX, remote: !!req.remote, dir: PLATFORM.defaultDir() }));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(html);
  }
  if (req.method === 'GET' && u.pathname === '/events') {
    if (u.searchParams.get('token') !== TOKEN) { res.writeHead(403); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify({ type: 'live', sessions: liveList(), hello: true })}\n\n`);
    clients.add(res); req.on('close', () => clients.delete(res)); return;
  }
  if (req.method === 'GET' && u.pathname === '/api/log') {
    if (req.headers['x-token'] !== TOKEN) return json(res, 403, { error: 'bad token' });
    const t = sessions.get(u.searchParams.get('sid') || '') || FOCUS; if (!t) return json(res, 200, { events: [], status: 'idle' });
    return json(res, 200, { sid: t.id, events: t.log.filter(e => e.type !== 'partial'), status: t.status, mode: t.mode, ledger: L.ledgerFor(t), queue: t.queue.slice(), live: liveList() });
  }
  if (req.method === 'GET' && u.pathname === '/api/file') {
    if (req.headers['x-token'] !== TOKEN) return json(res, 403, { error: 'bad token' });
    if (!cur()) return json(res, 400, { error: 'No session' });
    const f = require('./lib/safety').inside(cur().workdir, u.searchParams.get('path') || '');
    if (!f || cur().matcher.isSecret(path.relative(cur().workdir, f))) return json(res, 403, { error: 'Not allowed (outside the folder or protected)' });
    const t = L.readText(f); if (t == null) return json(res, 404, { error: 'Cannot read that file' });
    return json(res, 200, { path: path.relative(cur().workdir, f), content: t.slice(0, 200000), truncated: t.length > 200000 });
  }
  if (req.method === 'GET' && u.pathname === '/api/export') {
    if (req.headers['x-token'] !== TOKEN && u.searchParams.get('token') !== TOKEN) return json(res, 403, { error: 'bad token' });
    if (!cur()) return json(res, 400, { error: 'No session' });
    let md = `# ${cur().title || 'AI Agent task'}\n\n- Folder: ${cur().workdir}\n- Connection: ${cur().provider.kind}\n- Data: ${cur().sent} characters sent, ${cur().recv} received\n\n`;
    for (const e of cur().log) {
      if (e.type === 'user') md += `## You\n\n${e.text}\n\n`;
      else if (e.type === 'assistant') md += `**AI:** ${e.text}\n\n`;
      else if (e.type === 'action' && e.kind !== 'todo') md += `- \`${e.kind}\` ${String(e.detail).split('\n')[0].slice(0, 200)}\n`;
      else if (e.type === 'result') md += `  - ${e.ok ? 'ok' : 'FAILED'}: ${e.summary}\n`;
      else if (e.type === 'done') md += `\n## Done\n\n${e.text}\n`;
      else if (e.type === 'error') md += `\n> Problem: ${e.text}\n`;
    }
    const ev = cur().log, files = [...new Set(ev.filter(e => e.type === 'changes').flatMap(e => e.files.map(x => x.path)))], results = ev.filter(e => e.type === 'result'), t = cur().t || { model: 0, tools: 0, human: 0 };
    md += `\n## Report\n\n- Files changed: ${files.join(', ') || 'none'}\n- Actions: ${results.filter(e => e.ok).length} ok, ${results.filter(e => !e.ok).length} failed\n- Time (seconds): model ${Math.round(t.model / 1000)}, you ${Math.round(t.human / 1000)}, tools ${Math.round(t.tools / 1000)}\n`;
    res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': 'attachment; filename="ai-agent-task.md"' }); return res.end(md);
  }
  if (req.method === 'GET' && u.pathname === '/api/bridge-models') {
    if (req.headers['x-token'] !== TOKEN) return json(res, 403, { error: 'bad token' });
    try {
      const b = new URL(u.searchParams.get('url') || '');
      const isLocal = /^(127\.0\.0\.1|localhost|\[::1\])$/.test(b.hostname);
      const isTunnel = b.protocol === 'https:' && /(\.trycloudflare\.com|\.ngrok-free\.app|\.ngrok\.io|\.loca\.lt)$/i.test(b.hostname);
      if (!isLocal && !isTunnel) return json(res, 400, { error: 'Only local servers (127.0.0.1 / localhost) or an HTTPS tunnel (*.trycloudflare.com, *.ngrok-free.app, *.loca.lt) can be queried.' });
      const r = await fetch(b.origin + (b.pathname.replace(/\/+$/, '') || '') + '/models', { signal: AbortSignal.timeout(20000) });
      const j = await r.json(); return json(res, 200, { models: (j.data || j.models || []).map(m => m.id || m.name).filter(Boolean) });
    } catch (e) { return json(res, 400, { error: 'Could not reach that server: ' + e.message }); }
  }
  if (req.method === 'GET' && u.pathname === '/api/skills') {
    if (req.headers['x-token'] !== TOKEN) return json(res, 403, { error: 'bad token' });
    const SK = require('./lib/skills'); return json(res, 200, { skills: SK.list(u.searchParams.get('workdir') || (cur() && cur().workdir) || '').map(SK.pub) });
  }
  if (req.method === 'GET' && u.pathname === '/api/files') {
    if (req.headers['x-token'] !== TOKEN) return json(res, 403, { error: 'bad token' });
    if (!cur()) return json(res, 200, { files: [] });
    const s = cur(), files = [], stack = [''];
    while (stack.length && files.length < 300) {
      const dir = stack.pop(); let ents; try { ents = fs.readdirSync(path.join(s.workdir, dir), { withFileTypes: true }); } catch { continue; }
      for (const d of ents) {
        const rel = dir ? dir + '/' + d.name : d.name;
        if (d.isDirectory()) { if (!NOISE_DIRS.has(d.name) && !s.matcher.isNoiseDir(d.name) && !s.matcher.isSecret(rel)) stack.push(rel); }
        else if (d.isFile() && !s.matcher.isSecret(rel) && files.length < 300) files.push(rel);
      }
    }
    return json(res, 200, { files: files.sort() });
  }
  if (req.method === 'GET' && u.pathname === '/api/model-context') {
    if (req.headers['x-token'] !== TOKEN) return json(res, 403, { error: 'bad token' });
    try { return json(res, 200, await require('./lib/ollama').contextInfo(u.searchParams.get('url') || '', u.searchParams.get('model') || '')); }
    catch (e) { return json(res, 400, { error: e.message }); }
  }
  if (req.method === 'GET' && u.pathname === '/api/search') {
    if (req.headers['x-token'] !== TOKEN) return json(res, 403, { error: 'bad token' });
    return json(res, 200, { hits: store.searchSessions(u.searchParams.get('q') || '') });
  }
  if (req.method === 'GET' && u.pathname === '/api/sessions') {
    if (req.headers['x-token'] !== TOKEN) return json(res, 403, { error: 'bad token' });
    return json(res, 200, { sessions: store.listSessions(), current: cur() && cur().id });
  }
  if (req.method === 'POST' && u.pathname.startsWith('/api/')) {
    if (req.headers['x-token'] !== TOKEN) return json(res, 403, { error: 'bad token' });
    try {
      const b = await body(req); let out = {};
      if (b.sid) { const t = sessions.get(b.sid); if (t) als.enterWith(t); else if (!['/api/start', '/api/resume', '/api/session-delete', '/api/remote', '/api/skill-save', '/api/doctor', '/api/close'].includes(u.pathname)) throw new Error('That task is not open any more. Pick another tab or start a new one.'); }
      switch (u.pathname) {
        case '/api/start': out = { id: startSession(b).id }; break;
        case '/api/close': closeSession(sessions.get(b.sid) || null); out = { live: liveList() }; break;
        case '/api/say': say(b.text); break;
        case '/api/stop': stop(); break;
        case '/api/mode': if (cur()) { cur().mode = ['auto', 'plan'].includes(b.mode) ? b.mode : 'ask'; emit({ type: 'mode', mode: cur().mode }); } break;
        case '/api/approve': {
          const p = cur() && cur().pending.get(b.id);
          if (p && req.remote && b.allow && p.risk) throw new Error('Approve this one on the computer running the agent.');
          if (p) { cur().pending.delete(b.id); if (b.allow && b.always && p.sig) { cur().allow.add(p.sig); saveAllow(cur().workdir, cur().allow); } emit({ type: 'approved', id: b.id, allow: !!b.allow }); p.res(!!b.allow); }
          break;
        }
        case '/api/answer': { const r = cur() && cur().questions.get(b.id); if (r) { cur().questions.delete(b.id); emit({ type: 'answered', id: b.id, text: String(b.text || '') }); r(String(b.text || '')); } break; }
        case '/api/manual': if (cur() && cur().manualWait) { const w = cur().manualWait; cur().manualWait = null; w.res(String(b.text || '')); } else throw new Error('Not waiting for a reply'); break;
        case '/api/context': L.addPending(cur(), b); pushLedger(cur()); break;
        case '/api/context-remove': L.removePending(cur(), b.id); pushLedger(cur()); break;
        case '/api/resync': if (!cur()) throw new Error('No session yet'); cur().resync = 'you asked to resend everything'; emit({ type: 'note', text: 'Next message will resend the full context to AI in a fresh chat.' }); break;
        case '/api/undo': {
          if (!cur()) throw new Error('No session'); if (cur().status === 'running') throw new Error('Wait until the agent is idle to undo');
          const ch = cur().changes.get(b.id); if (!ch) throw new Error('Nothing to undo for that action'); const done = [], failed = [];
          for (const c of ch) { try { cur().tracker.restore(c); done.push(c.path); } catch (e) { failed.push(c.path + ': ' + e.message); } }
          cur().changes.delete(b.id);
          if (done.length) L.addPending(cur(), { kind: 'note', text: `The user undid the changes made by action ${b.id}. Restored files: ${done.join(', ')}. Their current content is attached if you had read them.` });
          emit({ type: 'undone', id: b.id, files: done, failed }); pushLedger(cur()); out = { done, failed }; break;
        }
        case '/api/queue': if (!cur()) throw new Error('Start a task first'); { const t = String(b.text || '').trim(); if (!t) throw new Error('Empty'); cur().queue.push(t); emit({ type: 'queue', items: cur().queue.slice() }); } break;
        case '/api/queue-clear': if (cur()) { const q = cur().queue; if (Number.isInteger(b.index)) q.splice(b.index, 1); else q.length = 0; emit({ type: 'queue', items: q.slice() }); } break;
        case '/api/budget': if (cur()) { cur().maxChars = Math.max(0, +b.chars || 0); pushLedger(cur()); } break;
        case '/api/undo-all': {
          if (!cur()) throw new Error('No session'); if (cur().status === 'running') throw new Error('Wait until the agent is idle to undo');
          const done = [], failed = [];
          for (const id of [...cur().changes.keys()].reverse()) { for (const c of [...cur().changes.get(id)].reverse()) { try { cur().tracker.restore(c); done.push(c.path); } catch (e) { failed.push(c.path + ': ' + e.message); } } cur().changes.delete(id); }
          if (done.length) L.addPending(cur(), { kind: 'note', text: `The user undid ALL file changes made in this task. Restored: ${[...new Set(done)].join(', ')}.` });
          emit({ type: 'undone_all', files: [...new Set(done)], failed }); pushLedger(cur()); out = { done: [...new Set(done)], failed }; break;
        }
        case '/api/diff': {
          if (!cur()) throw new Error('No session'); const first = new Map(), diffs = [];
          for (const ch of cur().changes.values()) for (const c of ch) if (!first.has(c.path)) first.set(c.path, c);
          for (const [rel, c] of first) {
            const abs = require('./lib/safety').inside(cur().workdir, rel); let now = ''; try { now = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : ''; } catch {}
            const before = c.before ? c.before.toString('utf8') : '';
            if (before === now) continue;
            diffs.push({ path: rel, kind: c.kind, diff: unifiedDiff(before, now, 3, 400) });
          }
          out = { diffs }; break;
        }
        case '/api/skill-save': { const SK = require('./lib/skills'), wd = path.resolve(String(b.workdir || (cur() && cur().workdir) || '')); if (!fs.existsSync(wd)) throw new Error('Pick the working folder first.'); out = { name: SK.save(wd, b) }; break; }
        case '/api/rollback': case '/api/trial': case '/api/task-export': case '/api/task-import': case '/api/card': {
          if (req.remote) throw new Error('Do this on the computer running the agent.');
          const T = require('./lib/transfer'), dir = String(b.workdir || (cur() && cur().workdir) || '');
          if (u.pathname === '/api/task-export') out = T.exportTask(b.id || (cur() && cur().id));
          else if (u.pathname === '/api/task-import') out = { id: T.importTask(b.data, dir) };
          else if (u.pathname === '/api/rollback') {
            if (!cur()) throw new Error('Open a task first.');
            if ([...sessions.values()].some(x => x.status === 'running')) throw new Error('Wait until running tasks finish.');
            out = { message: require('./lib/checkpoint').rollback(cur().workdir, cur().id) };
          }
          else if (u.pathname === '/api/card') { if (b.save) T.saveCard(dir, b.save); out = T.readCard(dir); }
          else {
            if (!dir) throw new Error('Pick the working folder first.');
            if ([...sessions.values()].some(x => x.status === 'running')) throw new Error('Wait until running tasks finish.');
            out = { message: require('./lib/trial').trial(dir, b.action) };
          }
          break;
        }
        case '/api/remote': out = remoteControl(b); break;
        case '/api/resume': out = { id: resume(b.id, b.workdir).id }; break;
        case '/api/session-delete': closeSession(sessions.get(b.id) || null); store.deleteSession(b.id); break;
        case '/api/doctor': out = { checks: await webp.doctor(cur() || { opts: {} }) }; break;
        default: return json(res, 404, {});
      }
      json(res, 200, out);
    } catch (e) { json(res, 400, { error: e.message }); }
    return;
  }
  res.writeHead(404); res.end();
};
const server = http.createServer(handler);

// ---------- phone access (opt-in, off at every start) ----------
const R = { server: null, code: null, codeExp: 0, sessions: new Map(), fails: [], lockUntil: 0 };
// Paired phones stay paired for 30 days (stored as hashes), so a phone reconnects by itself when phone access is turned on again.
const sha = x => crypto.createHash('sha256').update(x).digest('hex');
function loadDevices() { try { const j = JSON.parse(fs.readFileSync(path.join(store.DATA, 'devices.json'), 'utf8')), now = Date.now(); R.sessions = new Map(Object.entries(j).filter(([, v]) => now - v.t < 30 * 864e5)); } catch { R.sessions = new Map(); } }
function saveDevices() { try { fs.writeFileSync(path.join(store.DATA, 'devices.json'), JSON.stringify(Object.fromEntries(R.sessions))); } catch {} }
const hasDevice = ck => !!ck && R.sessions.has(sha(ck));
const newCode = () => { R.code = String(crypto.randomInt(0, 1000000)).padStart(6, '0'); R.codeExp = Date.now() + 10 * 60e3; };
function lanUrls() {
  const out = []; for (const list of Object.values(require('os').networkInterfaces())) for (const i of list || []) if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  out.sort((a, b) => (/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(a) ? 0 : 1) - (/^(192\.168|10\.|172\.(1[6-9]|2\d|3[01]))/.test(b) ? 0 : 1));
  return out.map(ip => `http://${ip}:${RPORT}`);
}
function hostUrl() { return `http://${require('os').hostname()}.local:${RPORT}`;
}
function remoteStatus() { let qr = null; try { if (R.server && lanUrls()[0]) qr = require('./lib/qr').svg(`${lanUrls()[0]}/pair#${R.code}`); } catch {}
  return { on: !!R.server, qr, urls: R.server ? lanUrls() : [], hostUrl: R.server ? hostUrl() : null, code: R.server ? R.code : null, expiresInS: R.server ? Math.max(0, Math.round((R.codeExp - Date.now()) / 1000)) : 0, devices: R.sessions.size, list: [...R.sessions].map(([k, v]) => ({ id: k.slice(0, 12), ip: v.ip, paired: v.t })), names: R.server ? [require('os').hostname() + '.local'] : [], locked: Date.now() < R.lockUntil }; }
function remoteControl(b) {
  if (b.enable === true && !R.server) {
    newCode(); loadDevices(); R.fails = []; R.lockUntil = 0;
    R.server = http.createServer(remoteGate); R.server.on('error', e => { emit({ type: 'error', text: 'Phone access could not start: ' + e.message }); R.server = null; emitLive({ type: 'remote', ...remoteStatus() }); });
    R.server.listen(RPORT, '0.0.0.0'); store.audit({ kind: 'remote', event: 'enabled' });
  } else if (b.enable === false && R.server) { R.server.closeAllConnections && R.server.closeAllConnections(); R.server.close(); R.server = null; store.audit({ kind: 'remote', event: 'disabled' }); }
  if (b.newCode && R.server) newCode();
  if (b.remove) { for (const k of [...R.sessions.keys()]) if (k.slice(0, 12) === b.remove) R.sessions.delete(k); saveDevices(); store.audit({ kind: 'remote', event: 'device removed' }); }
  if (b.revoke) { R.sessions.clear(); saveDevices(); store.audit({ kind: 'remote', event: 'devices revoked' }); }
  const st = remoteStatus(); emitLive({ type: 'remote', ...st }); return st;
}
const PAIR_PAGE = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pair</title><body style="font:16px system-ui;background:#0f1115;color:#e6e8ee;display:grid;place-items:center;height:100vh;margin:0"><div style="width:min(340px,90vw)"><h2>AI Agent</h2><p style="color:#8b93a7">Enter the 6-digit code shown on the laptop (Phone access panel).</p><input id=c inputmode=numeric maxlength=6 autofocus style="width:100%;font-size:28px;letter-spacing:.3em;text-align:center;padding:12px;border-radius:10px;border:1px solid #2a2f3d;background:#0b0d12;color:#fff"><button id=b style="width:100%;margin-top:12px;padding:14px;font-size:16px;border:0;border-radius:10px;background:#4d8dff;color:#fff">Connect</button><p id=m style="color:#ffb3b3;min-height:20px"></p></div><script>const go=async()=>{const r=await fetch('/pair-code',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:c.value})});const j=await r.json().catch(()=>({}));if(r.ok)location.href='/';else m.textContent=j.error||'Failed'};b.onclick=go;c.onkeydown=e=>{if(e.key==='Enter')go()};const h=location.hash.replace('#','');if(/^\\d{6}$/.test(h)){c.value=h;go()}</script>`;
function cookieOf(req) { const m = /(?:^|;\s*)dsr=([0-9a-f]{48})/.exec(req.headers.cookie || ''); return m && m[1]; }
function remoteGate(req, res) {
  req.remote = true; const u = new URL(req.url, 'http://x');
  if (!hostOk(req.headers.host, true)) { res.writeHead(403); return res.end('bad host'); }
  if (req.method === 'GET' && STATIC[u.pathname]) return serveStatic(req, res, u.pathname);
  if (req.method === 'GET' && u.pathname === '/pair') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(PAIR_PAGE); }
  if (req.method === 'POST' && u.pathname === '/pair-code') {
    return body(req).then(b => {
      const now = Date.now(); R.fails = R.fails.filter(t => now - t < 10 * 60e3);
      if (now < R.lockUntil) return json(res, 429, { error: 'Too many wrong codes. Locked for a few minutes.' });
      if (String(b.code || '') === R.code && now < R.codeExp) {
        const id = crypto.randomBytes(24).toString('hex'); R.sessions.set(sha(id), { ip: req.socket.remoteAddress, t: now }); saveDevices(); newCode();
        store.audit({ kind: 'remote', event: 'device paired', ip: req.socket.remoteAddress }); emitLive({ type: 'remote', ...remoteStatus() });
        res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': `dsr=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000` }); return res.end('{}');
      }
      R.fails.push(now); store.audit({ kind: 'remote', event: 'wrong code', ip: req.socket.remoteAddress });
      if (R.fails.length >= 5) { R.lockUntil = now + 10 * 60e3; R.fails = []; newCode(); }
      return json(res, 403, { error: now >= R.codeExp ? 'That code expired. Ask for a new one on the laptop.' : 'Wrong code.' });
    }).catch(() => json(res, 400, { error: 'bad request' }));
  }
  const ck = cookieOf(req);
  if (!hasDevice(ck)) { if (req.method === 'GET' && u.pathname === '/') { res.writeHead(302, { Location: '/pair' }); return res.end(); } res.writeHead(401); return res.end('not paired'); }
  return handler(req, res);
}
function remoteBackground() { /* codes expire by time; nothing to poll */ }

// keep the "what AI knows" panel live when files change behind its back
const lastLedger = new Map();
setInterval(() => { if (!clients.size) return; for (const t of sessions.values()) { const l = { ...L.ledgerFor(t), sid: t.id }, j = JSON.stringify(l); if (j !== lastLedger.get(t.id)) { lastLedger.set(t.id, j); emitLive(l); } } }, 2500).unref();
const shutdown = () => { try { for (const t of sessions.values()) { inSession(t, () => stop()); tools.killAll(t); persist(t); } } catch {} try { if (R.server) R.server.close(); } catch {} process.exit(0); };
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);

restoreOpen();
server.listen(PORT, HOST, () => console.log(`AI Agent running at http://localhost:${PORT}  (local only)`));
