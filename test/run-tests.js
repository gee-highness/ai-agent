'use strict';
// End-to-end tests. Offline: uses a fake OpenAI-style bridge and a fake AI chat page. Run: node test/run-tests.js
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { spawn, execSync } = require('child_process');
const OFF = process.env.PART === 'web' ? 20 : 0, ONLY = process.env.PART || '';
const AP = 4411 + OFF, CHAT = 4412 + OFF, BR = 4413 + OFF, CDP = 9444 + OFF;
const root = path.join(__dirname, '..');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dsagent-'));
let pass = 0, fail = 0; const failures = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
function check(name, cond, extra) { if (cond) { pass++; console.log('  ok  ' + name); } else { fail++; failures.push(name); console.log('  FAIL ' + name + (extra ? '  -> ' + String(extra).slice(0, 300) : '')); } }

// ---- fake bridge ----
let bridgeScript = [], bridgeReqs = [], bridgeFail = false;
http.createServer((req, res) => {
  let d = ''; req.on('data', c => d += c); req.on('end', () => {
    const b = JSON.parse(d || '{}'); bridgeReqs.push(b);
    if (bridgeFail) { res.writeHead(500); return res.end('boom'); }
    const n = b.messages.filter(m => m.role === 'assistant').length;
    const content = bridgeScript[Math.min(n, bridgeScript.length - 1)];
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
}).listen(BR, '127.0.0.1');

// ---- fake AI chat page ----
const submitted = [];
const webReplies = ['Running it.\n````agent\n<run>Write-Output web-ok</run>\n````', '<done>web finished</done>'];
http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/log') { let d = ''; req.on('data', c => d += c); req.on('end', () => { submitted.push(d); res.end('ok'); }); return; }
  res.writeHead(200, { 'Content-Type': 'text/html' });
  res.end(`<!doctype html><body><div id="msgs"></div><div id="root"></div><script>
  const replies=${JSON.stringify(webReplies)};let n=0;
  setTimeout(()=>{const t=document.createElement('textarea');t.id='chat-input';document.getElementById('root').appendChild(t);
   t.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();const v=t.value;t.value='';fetch('/log',{method:'POST',body:v});
     const r=replies[Math.min(n++,replies.length-1)];const box=document.createElement('div');box.className='ds-markdown';
     const parts=r.split('\\n');const pre=document.createElement('pre');const p=document.createElement('p');box.appendChild(p);
     setTimeout(()=>{document.getElementById('msgs').appendChild(box);let i=0;const tm=setInterval(()=>{i+=6;const cut=r.slice(0,i);
       const m=cut.match(/\`\`\`\`agent\\n([\\s\\S]*)/);if(m){if(!pre.parentNode)box.appendChild(pre);pre.textContent=m[1].replace(/\\n?\`+$/,'');}else if(!r.includes('\`\`\`\`')){p.textContent=cut;if(r.startsWith('<done>')){if(!pre.parentNode)box.appendChild(pre);pre.textContent=cut;}}
       if(i>=r.length)clearInterval(tm)},120)},800)}})},3000);
  <\/script></body>`);
}).listen(CHAT, '127.0.0.1');

// ---- start the agent server ----
const srv = spawn('node', ['server.js'], { cwd: root, env: { ...process.env, DS_DATA: path.join(work, 'data'), PORT: String(AP), DS_URL: `http://127.0.0.1:${CHAT}/`, DS_CDP_PORT: String(CDP), DS_PROFILE: path.join(work, 'profile'), DS_SETTLE: '2500', DS_HEADLESS: '1' } });
let srvLog = ''; srv.stdout.on('data', d => srvLog += d); srv.stderr.on('data', d => srvLog += d);
const base = `http://127.0.0.1:${AP}`;
let TOKEN = '', ev = [];
async function post(p, b, tok = TOKEN) { const r = await fetch(base + '/api/' + p, { method: 'POST', headers: { 'x-token': tok, 'Content-Type': 'application/json' }, body: JSON.stringify(b || {}) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }
async function waitFor(pred, ms = 20000, from = 0) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const e = ev.slice(from).find(pred); if (e) return e; await sleep(100); } return null; }
async function startSse() {
  const r = await fetch(`${base}/events?token=${TOKEN}`); const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '';
  (async () => { for (;;) { const { done, value } = await rd.read(); if (done) break; buf += dec.decode(value); let i; while ((i = buf.indexOf('\n\n')) >= 0) { const chunk = buf.slice(0, i); buf = buf.slice(i + 2); if (chunk.startsWith('data: ')) ev.push(JSON.parse(chunk.slice(6))); } } })();
}
async function session(opts) { // start a session and return the index to read events from
  ev.length = 0; const r = await post('start', { workdir: work, mode: 'auto', maxSteps: 10, ...opts });
  if (r.status !== 200) throw new Error('start failed ' + JSON.stringify(r.body)); return r;
}
const idle = (from = 0) => waitFor(e => e.type === 'status' && e.status === 'idle', 25000, from);
const bridge = (script, extra = {}) => { bridgeScript = script; bridgeReqs = []; bridgeFail = false; return { provider: { kind: 'openai', baseUrl: `http://127.0.0.1:${BR}/v1`, model: 'x' }, ...extra }; };
const resultsText = () => bridgeReqs.map(r => r.messages[r.messages.length - 1].content).join('\n');

(async () => {
  for (let i = 0; i < 50 && !srvLog.includes('running'); i++) await sleep(100);
  const html = await (await fetch(base + '/')).text(); TOKEN = (html.match(/const TOKEN='([0-9a-f]+)'/) || [])[1];
  if (ONLY !== 'web') {
  console.log('\n[security]');
  check('page serves a token', !!TOKEN);
  check('token not left as placeholder', !html.includes('__TOKEN__'));
  check('POST without token rejected', (await post('start', {}, 'nope')).status === 403);
  check('SSE with wrong token rejected', (await fetch(`${base}/events?token=bad`)).status === 403);
  const evil = await new Promise(r => http.get({ host: '127.0.0.1', port: AP, path: '/', headers: { Host: 'evil.example:4411' } }, x => r(x.statusCode)));
  check('wrong Host header rejected (DNS rebinding)', evil === 403);
  if (ONLY !== 'web') await startSse();

  console.log('\n[demo provider: error recovery, write, read]');
  await session({ task: 'demo', provider: { kind: 'mock' } });
  await waitFor(e => e.type === 'done', 90000); await idle();
  check('demo reached done', ev.some(e => e.type === 'done'));
  check('failing command reported non-zero', ev.some(e => e.type === 'result' && e.ok === false && e.code > 0));
  check('later command succeeded after error', ev.some(e => e.type === 'output' && /recovered from the error/.test(e.chunk)));
  check('file written inside working folder', fs.readFileSync(path.join(work, 'agent-demo.txt'), 'utf8').includes('Hello from the demo agent'));

  console.log('\n[bridge provider: fences, unicode, results fed back]');
  await session({ task: 'go', ...bridge(['Sure.\n````agent\n<run>Write-Output "fenced é✓"</run>\n````', '<run>\n```powershell\nWrite-Output inner-fence\n```\n</run>', '<done>fin</done>']) });
  await waitFor(e => e.type === 'done'); await idle();
  check('four-backtick agent block executed', ev.some(e => e.type === 'output' && e.chunk.includes('fenced')));
  check('unicode output preserved', ev.some(e => e.type === 'output' && e.chunk.includes('é✓')));
  check('inner ``` fence stripped from command', ev.some(e => e.type === 'output' && e.chunk.includes('inner-fence')));
  check('result with exit code sent back to model', /<result action="run" exit="0">[\s\S]*fenced/.test(resultsText()));
  check('system prompt includes web-format rule only for web/manual', !bridgeReqs[0].messages[0].content.includes('four backticks'));

  console.log('\n[approval flow]');
  await session({ task: 'x', mode: 'ask', ...bridge(['<run>Write-Output hello</run>', '<done>ok</done>']) });
  const ap = await waitFor(e => e.type === 'approval');
  check('ask mode asks before running', !!ap && !ap.risk);
  await post('approve', { id: ap.id, allow: false });
  await waitFor(e => e.type === 'done'); await idle();
  check('denied command did not run', !ev.some(e => e.type === 'output'));
  check('model told the user denied it', /denied/i.test(resultsText()));
  await session({ task: 'x', mode: 'ask', ...bridge(['<run>Write-Output allowed-run</run>', '<done>ok</done>']) });
  const ap2 = await waitFor(e => e.type === 'approval'); await post('approve', { id: ap2.id, allow: true });
  await waitFor(e => e.type === 'done'); await idle();
  check('approved command ran', ev.some(e => e.type === 'output' && e.chunk.includes('allowed-run')));

  console.log('\n[risk gating even in auto mode]');
  for (const [cmd, rx] of [['Invoke-WebRequest http://example.com', /internet/i], ['npm install left-pad', /internet/i], ['git push origin main', /internet/i], ['Remove-Item -Recurse -Force C:\\nothing', /destructive/i], ['Stop-Computer', /destructive/i]]) {
    await session({ task: 'x', mode: 'auto', ...bridge([`<run>${cmd}</run>`, '<done>ok</done>']) });
    const a = await waitFor(e => e.type === 'approval'); check(`auto mode still asks: ${cmd}`, !!a && rx.test(a.risk || ''), JSON.stringify(a));
    if (a) await post('approve', { id: a.id, allow: false }); await waitFor(e => e.type === 'done'); await idle();
  }
  await session({ task: 'x', mode: 'auto', ...bridge(['<run>Get-ChildItem -Force | Format-Table Name, Length</run>', '<done>ok</done>']) });
  await waitFor(e => e.type === 'done'); await idle();
  check('Format-Table is not mistaken for the destructive format command', !ev.some(e => e.type === 'approval'));
  await session({ task: 'x', mode: 'auto', ...bridge(['<run>Get-Date</run>', '<done>ok</done>']) });
  await waitFor(e => e.type === 'done'); await idle();
  check('safe command in auto mode runs with no prompt', !ev.some(e => e.type === 'approval'));

  console.log('\n[file safety]');
  await session({ task: 'x', ...bridge(['<read path="..\\..\\Windows\\win.ini"/>\n<write path="..\\escape.txt">bad</write>', '<done>ok</done>']) });
  await waitFor(e => e.type === 'done'); await idle();
  check('read outside folder refused', /Refused/.test(resultsText()));
  check('write outside folder refused and nothing written', !fs.existsSync(path.join(work, '..', 'escape.txt')));
  await session({ task: 'x', ...bridge(['<write path="sub\\dir\\a.txt">\nline1\nline2\n</write><read path="sub\\dir\\a.txt"/>', '<done>ok</done>']) });
  await waitFor(e => e.type === 'done'); await idle();
  check('write creates nested folders', fs.existsSync(path.join(work, 'sub', 'dir', 'a.txt')));
  check('leading newline trimmed, content exact', fs.readFileSync(path.join(work, 'sub', 'dir', 'a.txt'), 'utf8') === 'line1\nline2\n');
  check('read returns file content', /line1/.test(resultsText()));

  console.log('\n[robustness]');
  await session({ task: 'x', ...bridge(['just chatting', 'still chatting', 'more chatting']) });
  check('3 replies with no tags stop with an error', !!(await waitFor(e => e.type === 'error' && /action tags/.test(e.text)))); await idle();
  bridgeFail = true; await session({ task: 'x', provider: { kind: 'openai', baseUrl: `http://127.0.0.1:${BR}/v1` } });
  check('bridge HTTP 500 shows a clear error', !!(await waitFor(e => e.type === 'error' && /500/.test(e.text)))); await idle();
  await session({ task: 'x', provider: { kind: 'openai', baseUrl: 'http://127.0.0.1:1/v1' } });
  check('bridge down shows an error, no crash', !!(await waitFor(e => e.type === 'error'))); await idle();
  await session({ task: 'x', maxSteps: 2, ...bridge(['<run>Get-Date</run>']) });
  check('step limit enforced', !!(await waitFor(e => e.type === 'error' && /step limit/.test(e.text)))); await idle();
  check('bad working folder rejected', (await post('start', { task: 'x', workdir: 'Z:\\nope', provider: { kind: 'mock' } })).status === 400);
  const r2 = await post('start', { task: 'x', workdir: work, provider: { kind: 'mock' } }); const r3 = await post('start', { task: 'y', workdir: work, provider: { kind: 'mock' } });
  check('a second task can run at the same time as the first', r3.status === 200 && r2.body.id && r3.body.id && r2.body.id !== r3.body.id); { const k = ev.length; await post('stop', { sid: r2.body.id }); await post('stop', { sid: r3.body.id }); await idle(k); await sleep(600); }

  console.log('\n[stop kills a running command]');
  await session({ task: 'x', ...bridge(['<run>Start-Sleep 60</run>', '<done>ok</done>']) });
  await waitFor(e => e.type === 'output' || e.type === 'action'); await sleep(1500);
  const t0 = Date.now(), k0 = ev.length; await post('stop'); await idle(k0);
  check('stop returns to idle within 5s', Date.now() - t0 < 5000);
  check('stop reported to user', ev.some(e => e.type === 'error' && /Stopped/.test(e.text)));
  await sleep(1000);
  const left = execSync('powershell -NoProfile -Command "(Get-CimInstance Win32_Process -Filter \\"Name=\'powershell.exe\'\\" | Where-Object {$_.CommandLine -match \'Start-Sleep 60\'}).Count"').toString().trim();
  check('no orphan powershell left running', left === '' || left === '0', left);


  console.log('\n[context ledger]');
  fs.writeFileSync(path.join(work, 'AGENTS.md'), 'RULE: always be nice');
  fs.writeFileSync(path.join(work, 'pinned.txt'), 'pinned-file-body');
  fs.writeFileSync(path.join(work, 't.txt'), 'original');
  check('adding a note works', (await post('context', { kind: 'note', text: 'remember: the owner uses a limited data plan' })).status === 200);
  check('adding a file works', (await post('context', { kind: 'file', path: 'pinned.txt' })).status === 200);
  check('adding a missing file is rejected', (await post('context', { kind: 'file', path: 'nope.txt' })).status === 400);
  await session({ task: 'ledger', ...bridge(['<read path="t.txt"/>', '<run>Set-Content t.txt changed-content</run>', '<run>Write-Output step3</run>', '<done>ok</done>']) });
  await waitFor(e => e.type === 'done'); await idle();
  const first = bridgeReqs[0].messages[1].content;
  check('first message has environment snapshot + folder listing', first.includes('<environment>') && first.includes('t.txt'));
  check('first message includes project notes (AGENTS.md)', first.includes('RULE: always be nice'));
  check('first message includes the user note', first.includes('limited data plan'));
  check('first message includes the pinned file', first.includes('pinned-file-body'));
  const lastReq = bridgeReqs[2].messages[bridgeReqs[2].messages.length - 1].content;
  check('file changed behind its back is resent as a context-update', lastReq.includes('<context-update path="t.txt"') && lastReq.includes('changed-content'), lastReq);
  check('UI told what was sent', ev.some(e => e.type === 'context_sent' && e.items.some(i => /changed/.test(i))));
  const led = [...ev].reverse().find(e => e.type === 'ledger');
  check('ledger lists files AI has', led && led.has.some(h => h.path === 't.txt' && h.state === 'ok') && led.has.some(h => h.path === 'pinned.txt'), JSON.stringify(led));
  const kEdit = ev.length; fs.writeFileSync(path.join(work, 't.txt'), 'edited by the owner');
  check('panel flips to "changed" on its own when the owner edits a file', !!(await waitFor(e => e.type === 'ledger' && e.has.some(h => h.path === 't.txt' && h.state === 'changed'), 8000, kEdit)));
  await post('context', { kind: 'note', text: 'late note' });
  const led2 = await waitFor(e => e.type === 'ledger' && e.pending.length === 1);
  check('ledger shows a pending (not yet sent) note', !!led2);
  await session({ task: 'second', ...bridge(['<done>ok</done>']) });
  await waitFor(e => e.type === 'done'); await idle();
  check('pending note carried into the next task automatically', bridgeReqs[0].messages[1].content.includes('late note'));
  check('truncation tracked: big file marked partial', await (async () => { fs.writeFileSync(path.join(work, 'big.txt'), 'x'.repeat(20000)); await session({ task: 'big', ...bridge(['<read path="big.txt"/>', '<done>ok</done>']) }); await waitFor(e => e.type === 'done'); await idle(); const l = [...ev].reverse().find(e => e.type === 'ledger'); return l && l.has.some(h => h.path === 'big.txt' && h.state === 'partial'); })());

  console.log('\n[manual copy/paste provider]');
  await session({ task: 'hello task', provider: { kind: 'manual' } });
  const m1 = await waitFor(e => e.type === 'manual_request');
  check('first manual prompt contains protocol + task', m1 && m1.first && m1.prompt.includes('coding agent') && m1.prompt.includes('hello task') && m1.prompt.includes('four backticks'));
  const n1 = ev.length; await post('manual', { text: '````agent\n<run>Write-Output manual-ok</run>\n````' });
  const m2 = await waitFor(e => e.type === 'manual_request', 20000, n1);
  check('second manual prompt is only the result', m2 && !m2.first && m2.prompt.startsWith('<result action="run" exit="0">') && m2.prompt.includes('manual-ok'));
  await post('manual', { text: '<done>manual finished</done>' }); await waitFor(e => e.type === 'done'); await idle();
  check('manual flow completes', ev.some(e => e.type === 'done' && /manual finished/.test(e.text)));
  const n2 = ev.length; await post('say', { text: 'follow up' });
  const m3 = await waitFor(e => e.type === 'manual_request', 10000, n2);
  check('follow-up message continues same chat', m3 && !m3.first && m3.prompt === 'follow up'); { const k = ev.length; await post('stop'); await idle(k); }
  await session({ task: 'resync task', provider: { kind: 'manual' } });
  await waitFor(e => e.type === 'manual_request'); await post('manual', { text: '<run>Write-Output before-resync</run>' });
  await waitFor(e => e.type === 'manual_request' && !e.first); const n3 = ev.length;
  await post('resync'); await post('manual', { text: '<run>Write-Output more</run>' });
  const m4 = await waitFor(e => e.type === 'manual_request', 20000, n3);
  check('resync resends full history in a fresh prompt', m4 && m4.first && m4.prompt.includes('CONTEXT RESTORED') && m4.prompt.includes('before-resync') && m4.prompt.includes('resync task'), m4 && m4.prompt.slice(0, 200));
  check('UI told about the resync', ev.some(e => e.type === 'context_resync'));
  { const k = ev.length; await post('stop'); await idle(k); }

  }
  if (ONLY !== 'core') {
  if (ONLY === 'web') await startSse();
  console.log('\n[AI website provider vs fake chat page, real browser]');
  await session({ task: 'Run the web test', provider: { kind: 'deepseek-web' } });
  check('shows sign-in prompt while chat box missing', !!(await waitFor(e => e.type === 'login_needed', 30000)));
  check('continues automatically after sign-in', !!(await waitFor(e => e.type === 'login_ok', 30000)));
  check('command from website reply ran', !!(await waitFor(e => e.type === 'output' && e.chunk.includes('web-ok'), 40000)));
  check('website reply finished with done', !!(await waitFor(e => e.type === 'done' && /web finished/.test(e.text), 40000))); await idle();
  check('first prompt typed into chat had protocol + task', submitted[0] && submitted[0].includes('coding agent') && submitted[0].includes('Run the web test'), submitted[0]);
  check('second prompt typed was only the result', submitted[1] && submitted[1].startsWith('<result action="run" exit="0">'), submitted[1]);
  try { const v = await (await fetch(`http://127.0.0.1:${CDP}/json/version`)).json(); const ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r); ws.send(JSON.stringify({ id: 1, method: 'Browser.close' })); } catch {}

  }
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) console.log('Failed:\n - ' + failures.join('\n - '));
  srv.kill(); try { execSync(`taskkill /PID ${srv.pid} /T /F`, { stdio: 'ignore' }); } catch {}
  fs.rmSync(work, { recursive: true, force: true }); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('HARNESS ERROR', e, srvLog); srv.kill(); process.exit(2); });
