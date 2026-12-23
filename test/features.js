'use strict';
// Offline tests for the v2 tools, using a scripted fake model (no internet, no AI).
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');
const root = path.join(__dirname, '..'), work = fs.mkdtempSync(path.join(os.tmpdir(), 'dsfeat-'));
const AP = 4731, BR = 4732, sleep = ms => new Promise(r => setTimeout(r, ms));
let script = [], reqs = [], pass = 0, fail = 0;
const check = (n, ok, dbg) => { console.log((ok ? '  ok  ' : '  FAIL ') + n); if (!ok && dbg) console.log('      >> ' + String(typeof dbg === 'function' ? dbg() : dbg).slice(0, 700).replace(/\n/g, '\n         ')); ok ? pass++ : fail++; };
http.createServer((req, res) => { let d = ''; req.on('data', c => d += c); req.on('end', () => { if (req.method === 'GET') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ data: [{ id: 'fake-model' }] })); } reqs.push(JSON.parse(d)); const t = script.shift() || '<done>x</done>'; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ choices: [{ message: { content: t } }] })); }); }).listen(BR, '127.0.0.1');
const srv = spawn('node', ['server.js'], { cwd: root, env: { ...process.env, PORT: String(AP), REMOTE_PORT: '4733', DS_DATA: path.join(work, 'data') } });
let log = ''; srv.stdout.on('data', d => log += d); srv.stderr.on('data', d => log += d);
const base = `http://127.0.0.1:${AP}`; let TOKEN = '', ev = [];
const post = async (p, b) => { const r = await fetch(base + '/api/' + p, { method: 'POST', headers: { 'x-token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) }); return { status: r.status, body: await r.json().catch(() => ({})) }; };
const waitFor = async (pred, ms = 60000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const e = ev.find(pred); if (e) return e; await sleep(100); } return null; };
async function startSse() { const r = await fetch(`${base}/events?token=${TOKEN}`), rd = r.body.getReader(), dec = new TextDecoder(); let buf = ''; (async () => { for (;;) { const { done, value } = await rd.read(); if (done) break; buf += dec.decode(value); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const c = buf.slice(0, i); buf = buf.slice(i + 2); if (c.startsWith('data: ')) ev.push(JSON.parse(c.slice(6))); } } })(); }
async function run(steps, o = {}) { ev.length = 0; reqs = []; script = steps; const r = await post('start', { task: 'x', workdir: work, mode: 'auto', maxSteps: 12, provider: { kind: 'openai', baseUrl: `http://127.0.0.1:${BR}/v1`, model: 'x' }, ...o }); if (r.status !== 200) throw new Error(JSON.stringify(r.body)); await waitFor(e => e.type === 'status' && e.status === 'idle' && ev.some(x => x.type === 'status' && x.status === 'running')); await sleep(300); }
const lastUser = () => reqs.map(r => r.messages[r.messages.length - 1].content).join('\n=====\n');
const f = n => path.join(work, n);

(async () => {
  for (let i = 0; i < 50 && !log.includes('running'); i++) await sleep(100);
  TOKEN = ((await (await fetch(base + '/')).text()).match(/const TOKEN='([0-9a-f]+)'/) || [])[1]; await startSse();
  fs.writeFileSync(f('a.txt'), 'one\ntwo\nthree\nfour\nfive\n'); fs.writeFileSync(f('.env'), 'API_KEY=sk-abcdefghijklmnopqrstuvwx1234\n'); fs.mkdirSync(f('sub'), { recursive: true }); fs.writeFileSync(f('sub/b.js'), 'const needle = 1;\n');

  console.log('\n[read, grep, glob, secrets]');
  await run(['<read path="a.txt" start="2" end="3"/>\n<grep pattern="needle" glob="*.js"/>\n<glob>**/*.js</glob>\n<read path=".env"/>', '<done>ok</done>']);
  const t1 = lastUser();
  check('read range returns only lines 2-3', /two[\s\S]*three/.test(t1) && !/\bone\b/.test(t1.split('needle')[0].replace(/<environment>[\s\S]*<\/environment>/, '').replace(/<skills>[\s\S]*<\/skills>/, '')));
  check('grep finds match with path', /sub[\\/]b\.js/.test(t1) && /needle/.test(t1));
  check('glob lists js file', /b\.js/.test(t1));
  check('secret file read refused', /ok="false"/.test(t1) && /protected|secret|refus/i.test(t1), () => t1.slice(-600));
  check('secret value never sent', !reqs.some(r => JSON.stringify(r).includes('sk-abcdefghijklmnopqrstuvwx1234')));

  console.log('\n[edit + undo]');
  fs.writeFileSync(f('e.txt'), 'alpha\nbeta\ngamma\n');
  await run(['<edit path="e.txt"><old>beta</old><new>BETA</new></edit>', '<run>Get-Content e.txt</run>', '<done>ok</done>']);
  check('edit applied', fs.readFileSync(f('e.txt'), 'utf8').includes('BETA'));
  check('edit emitted diff', ev.some(e => e.type === 'action_detail' && /[-+] ?(beta|BETA)/.test(e.diff || '')), () => JSON.stringify(ev.filter(e => /detail|changes/.test(e.type)).map(e => e.diff || e.files)));
  const ch = ev.find(e => e.type === 'changes' && e.files.some(x => x.path === 'e.txt'));
  check('change recorded with undo', !!ch);
  await run(['<edit path="e.txt"><old>nomatch</old><new>x</new></edit>\n<run>Write-Output SHOULD-NOT-RUN</run>', '<done>ok</done>']);
  check('failed edit gives helpful error', /not found|no match|0 match/i.test(lastUser()));
  check('batch stops after first failure (command skipped)', !ev.some(e => e.type === 'output' && /SHOULD-NOT-RUN/.test(e.chunk)) && /skipped|NOT run/i.test(lastUser()));

  console.log('\n[safety]');
  ev.length = 0; reqs = []; script = ['<run>Get-Content C:\\Windows\\win.ini</run>', '<done>ok</done>'];
  await post('start', { task: 'x', workdir: work, mode: 'ask', provider: { kind: 'openai', baseUrl: `http://127.0.0.1:${BR}/v1`, model: 'x' } });
  check('path outside folder needs approval', !!(await waitFor(e => e.type === 'approval' && /outside/i.test(e.risk || ''), 20000)));
  await post('stop'); await waitFor(e => e.type === 'status' && e.status === 'idle'); await sleep(500);
  await run(['<run>Write-Output ("ghp_" + "abcdefghijklmnopqrstuvwxyz0123456789")</run>', '<done>ok</done>']);
  check('secret in command output redacted before sending', !reqs.some(r => JSON.stringify(r).includes('ghp_abcdefghijklmnopqrstuvwxyz0123456789')) && ev.some(e => e.type === 'redacted'), () => JSON.stringify(ev.filter(e => e.type === 'approval')) +  JSON.stringify(ev.filter(e => e.type === 'output' || e.type === 'redacted' || e.type === 'result').map(e => e.chunk || e.count || e.summary)) + '\n' + lastUser());

  console.log('\n[done guard, todo, ask, remember, plan mode]');
  await run(['<write path="w.txt">hi</write>', '<done>first</done>', '<done>second</done>']);
  check('first done rejected after unverified change', /have not run anything successfully|Verify first/.test(lastUser()));
  check('second done accepted', ev.some(e => e.type === 'done' && e.text === 'second'));
  await run(['<todo>\n- [x] a\n- [ ] b\n</todo>', '<done>ok</done>']);
  check('todo emitted', ev.some(e => e.type === 'todos' && e.items.length === 2 && e.items[0].done));
  script = ['<ask>Which color?</ask>', '<done>ok</done>']; ev.length = 0; reqs = [];
  await post('start', { task: 'x', workdir: work, mode: 'auto', provider: { kind: 'openai', baseUrl: `http://127.0.0.1:${BR}/v1`, model: 'x' } });
  const q = await waitFor(e => e.type === 'question'); check('question raised', !!q);
  if (q) { await post('answer', { id: q.id, text: 'blue' }); await waitFor(e => e.type === 'done'); }
  check('answer reaches the model', /blue/.test(lastUser()));
  ev.length = 0; reqs = []; script = ['<remember>Tests run with pytest -q</remember>', '<done>ok</done>'];
  await post('start', { task: 'x', workdir: work, mode: 'auto', maxSteps: 12, provider: { kind: 'openai', baseUrl: `http://127.0.0.1:${BR}/v1`, model: 'x' } });
  const lesson = await waitFor(e => e.type === 'approval' && /lesson/.test(e.risk || ''), 20000);
  check('saving a lesson asks even in auto mode', !!lesson);
  if (lesson) await post('approve', { id: lesson.id, allow: true });
  await waitFor(e => e.type === 'done');
  check('remember writes memory file', fs.existsSync(f('.dsagent/memory.md')) && /pytest/.test(fs.readFileSync(f('.dsagent/memory.md'), 'utf8')));
  await run(['<write path="plan.txt">x</write>', '<done>ok</done>'], { mode: 'plan' });
  check('plan mode blocks writes', !fs.existsSync(f('plan.txt')) && /PLAN MODE/.test(lastUser()));

  console.log('\n[loop breaker, edit hints]');
  const same = '<read path="a.txt"/>';
  ev.length = 0; reqs = []; script = [same, same, same, same, '<done>ok</done>'];
  await post('start', { task: 'x', workdir: work, mode: 'auto', maxSteps: 12, provider: { kind: 'openai', baseUrl: `http://127.0.0.1:${BR}/v1`, model: 'x' } });
  const hint = await waitFor(e => e.type === 'question' && /repeating/.test(e.text), 20000);
  check('third repeat is not run and the model is told', /three times in a row/.test(lastUser()));
  check('fourth repeat asks the user for a hint', !!hint);
  if (hint) { await post('answer', { id: hint.id, text: 'try-another-file' }); await waitFor(e => e.type === 'done'); }
  check('the hint reaches the model', /try-another-file/.test(lastUser()));
  const rep = '<write path="loop.txt">again</write>';
  await run([rep, rep, rep, '<done>ok</done>', '<done>ok</done>']);
  check('repeated file changes are undone', !fs.existsSync(f('loop.txt')) && /were undone: loop\.txt/.test(lastUser()));
  fs.writeFileSync(f('h.txt'), 'function a() {\n  return 1;\n}\n');
  await run(['<edit path="h.txt"><old>function b() {\n  return 1;\n}</old><new>x</new></edit>', '<done>ok</done>']);
  check('failed edit shows the closest match', /closest match starts at line 1/.test(lastUser()));
  await run(['<edit path=".env"><old>API_KEY\nzzz</old><new>x</new></edit>', '<done>ok</done>']);
  check('failed edit on a secret file shows none of it', !/closest match|does appear near/.test(lastUser()));

  console.log('\n[project check after edits]');
  const ck = f('ck'); fs.mkdirSync(path.join(ck, '.dsagent'), { recursive: true });
  fs.writeFileSync(path.join(ck, '.dsagent', 'check.txt'), 'Write-Output CHECK-RAN; exit 1\n');
  ev.length = 0; reqs = []; script = ['<write path="c.txt">hi</write>', '<done>first</done>', '<done>second</done>'];
  await post('start', { task: 'x', workdir: ck, mode: 'auto', maxSteps: 12, provider: { kind: 'openai', baseUrl: `http://127.0.0.1:${BR}/v1`, model: 'x' } });
  const ckAsk = await waitFor(e => e.type === 'approval' && /check\.txt/.test(e.risk || ''), 20000);
  check('auto mode asks before running a saved project check', !!ckAsk && !ev.some(e => e.type === 'output' && /CHECK-RAN/.test(e.chunk)));
  if (ckAsk) await post('approve', { id: ckAsk.id, allow: true });
  await waitFor(e => e.type === 'done');
  check('failing check output reaches the model', /CHECK-RAN/.test(lastUser()) && /exit="1"/.test(lastUser()));

  console.log('\n[repo map and short prompt]');
  const rm = f('rm'); fs.mkdirSync(rm, { recursive: true });
  fs.writeFileSync(path.join(rm, 'aaa.js'), 'function other() {}\n'); fs.writeFileSync(path.join(rm, 'zzz.js'), 'function invoiceTotal() {}\n');
  await run(['<done>ok</done>'], { workdir: rm, task: 'fix the invoice total', provider: { kind: 'openai', baseUrl: `http://127.0.0.1:${BR}/v1`, model: 'demo:7b' } });
  const sys = reqs[0].messages[0].content;
  check('related file is listed first', sys.indexOf('zzz.js') >= 0 && sys.indexOf('zzz.js') < sys.indexOf('aaa.js'));
  check('small model gets the short prompt only', /exactly ONE action/.test(sys) && !/ASK DISCIPLINE/.test(sys) && sys.length < 2500);

  console.log('\n[fresh context per step, protected files]');
  await run(['<read path="a.txt"/>', '<todo>\n- [x] first\n- [ ] second\n</todo>', '<done>ok</done>'], { provider: { kind: 'openai', baseUrl: `http://127.0.0.1:${BR}/v1`, model: 'demo:7b' } });
  const lastReq = reqs[reqs.length - 1].messages;
  check('ticking a step clears older messages', lastReq.length === 3 && /Earlier messages were cleared/.test(lastReq[2].content));
  const pt = f('pt'); fs.mkdirSync(path.join(pt, '.dsagent'), { recursive: true });
  fs.writeFileSync(path.join(pt, '.dsagent', 'protected.txt'), 'keep.txt\n');
  ev.length = 0; reqs = []; script = ['<write path="keep.txt">x</write>', '<done>ok</done>'];
  await post('start', { task: 'x', workdir: pt, mode: 'auto', provider: { kind: 'openai', baseUrl: `http://127.0.0.1:${BR}/v1`, model: 'x' } });
  const guard = await waitFor(e => e.type === 'approval' && /protected list/.test(e.risk || ''), 20000);
  check('writing a protected file asks even in auto mode', !!guard && !fs.existsSync(path.join(pt, 'keep.txt')));
  if (guard) await post('approve', { id: guard.id, allow: false });
  await waitFor(e => e.type === 'done');
  check('denied protected write leaves no file', !fs.existsSync(path.join(pt, 'keep.txt')));

  console.log('\n[model size profiles]');
  const P = require('../lib/profile'), LOCALP = { kind: 'openai', baseUrl: 'http://127.0.0.1:11434/v1' };
  check('size follows the model name', P.profile({ ...LOCALP, model: 'q:7b' }).size === 'small' && P.profile({ ...LOCALP, model: 'q:14b' }).size === 'medium' && P.profile({ ...LOCALP, model: 'q:30b' }).size === 'large');
  check('a bigger context gives more room', P.profile({ ...LOCALP, model: 'q:30b', ctx: 32768 }).chars > P.profile({ ...LOCALP, model: 'q:30b' }).chars);
  const long = [{ role: 'system', content: 'S' }, { role: 'user', content: 'TASK' }, ...Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'user' : 'assistant', content: 'm'.repeat(2000) })), { role: 'user', content: 'LAST' }];
  const cut = P.fit(long, 9000);
  check('old history is trimmed, task and latest message kept', cut.reduce((n, m) => n + m.content.length, 0) <= 9000 && cut[1].content === 'TASK' && cut[cut.length - 1].content === 'LAST');

  console.log('\n[ollama context]');
  const fake = http.createServer((q, r) => { q.resume(); r.end(JSON.stringify(q.url === '/api/show' ? { model_info: { 'qwen2.context_length': 32768 }, parameters: 'num_ctx 8192' } : { models: [{ name: 'q:7b', context_length: 4096 }] })); });
  await new Promise(res => fake.listen(0, '127.0.0.1', res));
  const info = await require('../lib/ollama').contextInfo(`http://127.0.0.1:${fake.address().port}/v1`, 'q:7b');
  fake.close(); fake.closeAllConnections();
  check('reads maximum, set and loaded context', info.max === 32768 && info.set === 8192 && info.loaded === 4096, () => JSON.stringify(info));

  console.log('\n[cut-off reply, cwd, background]');
  await run(['Working on it <write path="cut.txt">partial', '<done>ok</done>']);
  check('cut-off tag reported, nothing written', !fs.existsSync(f('cut.txt')) && /cut off/i.test(lastUser()));
  await run(['<run>Set-Location sub</run>', '<run>Get-Location</run>', '<done>ok</done>']);
  check('working folder persists between commands', ev.some(e => e.type === 'output' && /[\\/]sub/.test(e.chunk)), () => JSON.stringify(ev.filter(e => e.type === 'output' || e.type === 'result' || e.type === 'error')));
  await run(['<run bg="srv">Write-Output ready; Start-Sleep 30</run>', '<bg name="srv" action="read"/>', '<bg name="srv" action="stop"/>', '<done>ok</done>']);
  check('background process start/read/stop', /ready/.test(lastUser()) || reqs.some(r => /ready/.test(r.messages[r.messages.length - 1].content)));

  console.log('\n[diff, undo-all, export, local models]');
  fs.writeFileSync(f('u1.txt'), 'orig1\n');
  await run(['<edit path="u1.txt"><old>orig1</old><new>changed1</new></edit>', '<write path="u2.txt">new file\n</write>', '<run>Get-Content u1.txt</run>', '<done>ok</done>']);
  const dj = (await post('diff')).body;
  check('cumulative diff lists both files', dj.diffs && dj.diffs.some(d => d.path === 'u1.txt' && /changed1/.test(d.diff)) && dj.diffs.some(d => d.path === 'u2.txt'), () => JSON.stringify(dj));
  const ex = await fetch(base + '/api/export', { headers: { 'x-token': TOKEN } });
  check('export gives markdown transcript', ex.status === 200 && /## Done/.test(await ex.text()));
  const ua = (await post('undo-all')).body;
  check('undo-all restores edit and removes created file', fs.readFileSync(f('u1.txt'), 'utf8') === 'orig1\n' && !fs.existsSync(f('u2.txt')), () => JSON.stringify(ua));
  const bm = await fetch(base + '/api/bridge-models?url=' + encodeURIComponent('http://example.com/v1'), { headers: { 'x-token': TOKEN } });
  check('model lookup refuses non-local servers', bm.status === 400);
  const bm2 = await fetch(base + '/api/bridge-models?url=' + encodeURIComponent(`http://127.0.0.1:${BR}/v1`), { headers: { 'x-token': TOKEN } });
  check('model lookup of a local server lists models', bm2.status === 200 && (await bm2.json()).models[0] === 'fake-model');

  console.log('\n[heavy jobs, fetch rules, remembered permissions]');
  ev.length = 0; reqs = []; script = ['<run>ffmpeg -version</run>', '<done>ok</done>'];
  await post('start', { task: 'x', workdir: work, mode: 'auto', provider: { kind: 'openai', baseUrl: `http://127.0.0.1:${BR}/v1`, model: 'x' } });
  check('heavy job needs approval even in auto mode', !!(await waitFor(e => e.type === 'approval' && /Heavy job/.test(e.risk || ''), 20000)));
  await post('stop'); await waitFor(e => e.type === 'status' && e.status === 'idle'); await sleep(500);
  await run(['<fetch url="http://192.168.1.1/admin"/>', '<done>ok</done>']);
  check('fetch refuses private network addresses', /private/i.test(lastUser()));
  await run(['<fetch urls=""/>', '<done>ok</done>']);
  check('fetch with no URL explains the usage', /No URL given/.test(lastUser()));
  ev.length = 0; reqs = []; script = ['<run>Get-Date -Format yyyy</run>', '<done>ok</done>'];
  await post('start', { task: 'x', workdir: work, mode: 'ask', provider: { kind: 'openai', baseUrl: `http://127.0.0.1:${BR}/v1`, model: 'x' } });
  const ap = await waitFor(e => e.type === 'approval', 20000);
  check('ask mode shows a command signature', !!(ap && ap.sig));
  if (ap) await post('approve', { id: ap.id, allow: true, always: true });
  await waitFor(e => e.type === 'status' && e.status === 'idle'); await sleep(400);
  check('"always allow" is remembered in the project folder', fs.existsSync(f('.dsagent/allow.json')) && JSON.parse(fs.readFileSync(f('.dsagent/allow.json'), 'utf8')).length >= 1);
  await run(['<run>Get-Date -Format yyyy</run>', '<done>ok</done>'], { mode: 'ask' });
  check('a remembered command runs without asking in a new task', !ev.some(e => e.type === 'approval') && ev.some(e => e.type === 'done'));
  const lg = ev.filter(e => e.type === 'ledger' && e.io && e.io.timing).pop();
  check('time spent is measured (model / you / tools)', !!lg && typeof lg.io.timing.tools === 'number');

  console.log('\n[skills]');
  const sk = await (await fetch(`http://127.0.0.1:${AP}/api/skills?workdir=${encodeURIComponent(work)}`, { headers: { 'x-token': TOKEN } })).json();
  check('built-in skills are listed with icon and hint', sk.skills.some(s => s.name === 'video-review' && s.icon && s.placeholder) && sk.skills.length >= 5);
  const sv = (await post('skill-save', { workdir: work, name: 'Check Links!', description: 'test', body: '1. do a thing\n2. finish', data: 'internet' })).body;
  check('saving a new skill writes it into the project folder', sv.name === 'check-links' && fs.existsSync(f('.dsagent/skills/check-links/SKILL.md')));
  const sk2 = await (await fetch(`http://127.0.0.1:${AP}/api/skills?workdir=${encodeURIComponent(work)}`, { headers: { 'x-token': TOKEN } })).json();
  check('the new skill shows up in the list at once (marked as the owner\'s, 2 steps, uses data)', sk2.skills.some(s => s.name === 'check-links' && s.source === 'project' && s.steps === 2 && s.data === 'internet'));
  await run(['<skill name="check-links"/>', '<skill name="nope"/>', '<done>ok</done>']);
  check('<skill> returns the playbook', /do a thing/.test(lastUser()) || reqs.some(r => /# Skill: check-links/.test(JSON.stringify(r))));
  await run(['<newskill name="auto-made" description="made by the model" icon="🤖">1. read x\n2. finish</newskill>', '<done>ok</done>']);
  check('the model can save a skill itself (auto mode), and it is listed', fs.existsSync(f('.dsagent/skills/auto-made/SKILL.md')) && ev.some(e => e.type === 'skills_changed'));
  await run(['<newskill name="bad"></newskill>', '<done>ok</done>']);
  check('an incomplete skill is refused with an explanation', /needs name/.test(lastUser()));
  await run(['<done>ok</done>'], { task: '/summarize-folder the docs' });
  check('"/skill text" sends the playbook with the task', (c => /Use the "summarize-folder" skill\. Task: the docs/.test(c) && /Read-only task/.test(c))(reqs[0].messages.map(m => m.content).join('\n')));
  await run(['<done>ok</done>']);
  check('first message lists the skills menu', /<skills>[\s\S]*video-review/.test(JSON.stringify(reqs[0] || '')));

  console.log('\n[several tasks at once]');
  ev.length = 0;
  const ma = (await post('start', { task: 'a', workdir: work, mode: 'auto', provider: { kind: 'mock' } })).body.id, mb = (await post('start', { task: 'b', workdir: work, mode: 'auto', provider: { kind: 'mock' } })).body.id;
  await sleep(1200);
  const L1 = await (await fetch(`${base}/api/log?sid=${ma}`, { headers: { 'x-token': TOKEN } })).json();
  check('two tasks are open and running side by side', ma !== mb && L1.live.filter(x => x.id === ma || x.id === mb).length === 2 && L1.live.some(x => x.id === mb && x.status === 'running'));
  check('every event is tagged with its task, and logs stay separate', ev.filter(e => e.sid === ma).length > 0 && ev.filter(e => e.sid === mb).length > 0 && L1.events.every(e => !e.sid || e.sid === ma));
  await post('stop', { sid: ma }); await post('stop', { sid: mb }); await sleep(800);
  const cl = (await post('close', { sid: ma })).body;
  check('closing a task removes its tab but keeps its history file', !cl.live.some(x => x.id === ma) && fs.existsSync(path.join(work, 'data', 'sessions', ma + '.json')));
  check('an unknown task id is refused clearly', /not open any more/.test(JSON.stringify((await post('say', { sid: 'nope', text: 'x' })).body)));
  const pwa = await Promise.all(['/manifest.webmanifest', '/sw.js', '/icon-192.png', '/offline.html'].map(x => fetch(base + x).then(r => r.status)));
  check('PWA files are served (manifest, service worker, icon, offline page)', pwa.every(x => x === 200), () => pwa.join());

  console.log('\n[phone access]');
  const R = 'http://127.0.0.1:4733', rpost = (p, b, h = {}) => fetch(R + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify(b || {}), redirect: 'manual' });
  check('phone port closed until turned on', await fetch(R + '/pair').then(() => false, () => true));
  let st = (await post('remote', { enable: true })).body;
  check('turning on gives a 6-digit code', /^\d{6}$/.test(st.code || ''), () => JSON.stringify(st));
  check('status carries an offline QR code (svg) for the pairing link', st.qr === null || /^<svg[\s\S]*<path/.test(st.qr), () => String(st.qr).slice(0, 60));
  check('PWA files load before pairing (needed to install)', (await fetch(R + '/manifest.webmanifest')).status === 200 && (await fetch(R + '/sw.js')).status === 200);
  const home = await fetch(R + '/', { redirect: 'manual' });
  check('unpaired phone is sent to the pairing page', home.status === 302 && home.headers.get('location') === '/pair');
  check('unpaired phone cannot use the API or events', (await rpost('/api/say', { text: 'x' })).status === 401 && (await fetch(R + '/events?token=x')).status === 401);
  const spoof = await new Promise(r => http.get({ host: '127.0.0.1', port: 4733, path: '/pair', headers: { Host: 'evil.example:4733' } }, x => r(x.statusCode)));
  check('wrong Host header refused on the phone port', spoof === 403);
  const good = String(st.code), bad = good === '000000' ? '111111' : '000000';
  check('wrong code refused', (await rpost('/pair-code', { code: bad })).status === 403);
  let pr = await rpost('/pair-code', { code: good }); const cookie = (pr.headers.get('set-cookie') || '').split(';')[0];
  check('right code pairs the phone and sets a device cookie', pr.status === 200 && /^dsr=[0-9a-f]{48}$/.test(cookie));
  check('the code cannot be reused after pairing', (await rpost('/pair-code', { code: good })).status === 403);
  const page = await fetch(R + '/', { headers: { Cookie: cookie } });
  check('paired phone gets the app page with its token', page.status === 200 && /const TOKEN='[0-9a-f]+'/.test(await page.text()));
  check('phone cannot read or change the phone-access settings', (await rpost('/api/remote', { enable: false }, { Cookie: cookie })).status === 403);
  for (let i = 0; i < 5; i++) await rpost('/pair-code', { code: bad });
  st = (await post('remote', {})).body;
  check('five wrong codes lock pairing', (await rpost('/pair-code', { code: st.code })).status === 429);
  await post('remote', { revoke: true });
  check('disconnecting phones invalidates their cookie', (await fetch(R + '/', { headers: { Cookie: cookie }, redirect: 'manual' })).status === 302);
  await post('remote', { enable: false }); await sleep(300);
  check('turning off closes the phone port', await fetch(R + '/pair').then(() => false, () => true));

  console.log('\n[resume with a missing folder]');
  const gone = path.join(work, 'will-vanish'); fs.mkdirSync(gone, { recursive: true });
  await run(['<done>ok</done>'], { workdir: gone });
  const sid = ev.find(e => e.type === 'session')?.id || (await (await fetch(base + '/api/sessions', { headers: { 'x-token': TOKEN } })).json()).current;
  await sleep(500); fs.rmSync(gone, { recursive: true, force: true });
  const lst = await (await fetch(base + '/api/sessions', { headers: { 'x-token': TOKEN } })).json();
  check('session list marks a session whose folder is gone', lst.sessions.some(x => x.id === sid && x.missing));
  const r1 = await post('resume', { id: sid }); check('resuming without a new folder says so clearly', r1.status !== 200 && /MISSING_FOLDER/.test(JSON.stringify(r1.body)));
  const r2 = await post('resume', { id: sid, workdir: work }); check('resuming into another folder works and keeps the history', r2.status === 200);
  console.log('\n[persistence]');
  const sess = await (await fetch(base + '/api/sessions', { headers: { 'x-token': TOKEN } })).json();
  check('sessions saved to disk and listed', sess.sessions.length >= 5);
  check('audit log written', fs.readdirSync(path.join(work, 'data')).some(n => /^audit-/.test(n)));

  console.log(`\n${pass} passed, ${fail} failed`);
  srv.kill(); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('HARNESS ERROR', e, log); srv.kill(); process.exit(2); });
