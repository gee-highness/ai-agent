'use strict';
// Persistence: session history (so a restart does not lose work) and an append-only audit log of every action.
const fs = require('fs'), path = require('path');
const DATA = process.env.DS_DATA || path.join(__dirname, '..', 'data');
const SESS = path.join(DATA, 'sessions');
fs.mkdirSync(SESS, { recursive: true });

function audit(rec) {
  try { fs.appendFileSync(path.join(DATA, `audit-${new Date().toISOString().slice(0, 10)}.jsonl`), JSON.stringify({ t: new Date().toISOString(), ...rec }) + '\n'); } catch {}
}
function saveSession(s, log) {
  try {
    const slim = []; let out = 0;
    for (const e of log) { if (e.type === 'output') { out += e.chunk.length; if (out > 200000) continue; } if (e.type === 'partial' || e.type === 'partial_end') continue; slim.push(e); }
    fs.writeFileSync(path.join(SESS, s.id + '.json'), JSON.stringify({
      id: s.id, title: s.title, workdir: s.workdir, provider: s.provider.kind, baseUrl: s.provider.baseUrl, model: s.provider.model, mode: s.mode, created: s.created, updated: Date.now(), status: s.status,
      opts: s.opts, todos: s.todos, messages: s.messages, log: slim, io: { sent: s.sent, recv: s.recv }
    }));
  } catch {}
}
function listSessions() {
  const out = [];
  for (const f of fs.readdirSync(SESS)) {
    if (!f.endsWith('.json')) continue;
    try { const j = JSON.parse(fs.readFileSync(path.join(SESS, f), 'utf8')); out.push({ id: j.id, title: j.title, missing: !fs.existsSync(j.workdir), workdir: j.workdir, provider: j.provider, updated: j.updated, created: j.created, steps: j.log.filter(e => e.type === 'action').length, done: j.log.some(e => e.type === 'done') }); } catch {}
  }
  return out.sort((a, b) => b.updated - a.updated).slice(0, 60);
}
// Plain text search over what was said in saved tasks (not the system prompt or file contents)
function searchSessions(q) {
  const want = String(q).trim().toLowerCase(), out = [];
  if (want.length < 2) return out;
  for (const s of listSessions()) {
    try {
      const j = loadSession(s.id), e = j.log.find(x => ['user', 'assistant', 'done', 'error'].includes(x.type) && String(x.text || '').toLowerCase().includes(want));
      if (e) { const at = e.text.toLowerCase().indexOf(want); out.push({ id: s.id, title: s.title, snippet: e.text.slice(Math.max(0, at - 40), at + 80) }); }
    } catch {}
  }
  return out.slice(0, 20);
}
function loadSession(id) { if (!/^[\w-]+$/.test(id)) throw new Error('bad id'); return JSON.parse(fs.readFileSync(path.join(SESS, id + '.json'), 'utf8')); }
function deleteSession(id) { if (!/^[\w-]+$/.test(id)) throw new Error('bad id'); try { fs.unlinkSync(path.join(SESS, id + '.json')); } catch {} }
function saveOpen(ids, focus) { try { fs.writeFileSync(path.join(DATA, 'open.json'), JSON.stringify({ ids, focus })); } catch {} }
function loadOpen() { try { return JSON.parse(fs.readFileSync(path.join(DATA, 'open.json'), 'utf8')); } catch { return { ids: [] }; } }
function writeToken(tok) { try { fs.writeFileSync(path.join(DATA, '.token'), tok); } catch {} }
// Remove sessions that automated tests left behind (their folders were in the temp directory).
function purgeTestSessions() {
  let n = 0; const tmp = require('os').tmpdir().toLowerCase();
  for (const f of fs.readdirSync(SESS)) {
    if (!f.endsWith('.json')) continue;
    try { const j = JSON.parse(fs.readFileSync(path.join(SESS, f), 'utf8')); const w = String(j.workdir || '').toLowerCase(); if (w.startsWith(tmp) && /dsagent-/.test(w)) { fs.unlinkSync(path.join(SESS, f)); n++; } } catch {}
  }
  return n;
}
module.exports = { searchSessions, saveOpen, loadOpen, purgeTestSessions, audit, saveSession, listSessions, loadSession, deleteSession, writeToken, DATA };
