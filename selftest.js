'use strict';
// After an update: node selftest.js. Runs the offline demo on a private port with temporary folders. No internet.
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn } = require('child_process');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dsagent-self-'));
const port = 4741, base = 'http://127.0.0.1:' + port;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const srv = spawn(process.execPath, ['server.js'], { cwd: __dirname, stdio: 'ignore', env: { ...process.env, PORT: String(port), REMOTE_PORT: String(port + 1), DS_DATA: path.join(work, 'data') } });

async function main() {
  let page = '';
  for (let i = 0; i < 50 && !page; i++) { await sleep(200); try { page = await (await fetch(base + '/')).text(); } catch {} }
  const key = (page.match(/const TOKEN='([^']+)'/) || [])[1];
  if (!key) throw new Error('The app did not start.');
  const headers = { 'x-token': key, 'Content-Type': 'application/json' };
  const started = await (await fetch(base + '/api/start', { method: 'POST', headers, body: JSON.stringify({ task: 'demo', workdir: work, mode: 'auto', provider: { kind: 'mock' } }) })).json();
  if (!started.id) throw new Error(started.error || 'The demo did not start.');
  for (let i = 0; i < 150; i++) {
    await sleep(400);
    const log = await (await fetch(base + '/api/log?sid=' + started.id, { headers })).json();
    if ((log.events || []).some(e => e.type === 'done')) return;
  }
  throw new Error('The demo did not finish within a minute.');
}

main().then(() => console.log('Self-test passed.'), e => { console.log('Self-test FAILED: ' + e.message); process.exitCode = 1; })
  .finally(() => srv.kill());
