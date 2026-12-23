'use strict';
// Context ledger: what AI has actually been told, and what it hasn't. The model only knows what we type into its chat.
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const CTX_FILE = 6000;
const PRE = [];                 // items the user added before any session exists
let pid = 0;
const sha = t => crypto.createHash('sha1').update(t).digest('hex').slice(0, 12);
function readText(f) { try { const st = fs.statSync(f); if (!st.isFile() || st.size > 2e6) return null; return fs.readFileSync(f, 'utf8'); } catch { return null; } }
const clipTo = (t, n) => t.length > n ? t.slice(0, n) + '\n...[shortened]' : t;

function newCtx(prev) { return { seen: new Map(), pending: [...PRE.splice(0), ...(prev ? prev.pending : [])], resyncs: 0 }; }
function noteSeen(s, rel, abs, full, sent, via) { s.ctx.seen.set(abs.toLowerCase(), { path: rel, abs, hash: sha(full), size: full.length, partial: sent < full.length, via, gone: false }); }

function ledgerFor(s) {
  const has = [], pend = s ? s.ctx.pending : PRE;
  if (s) for (const e of s.ctx.seen.values()) {
    const cur = readText(e.abs);
    has.push({ path: e.path, size: e.size, via: e.via, state: cur == null ? 'deleted' : sha(cur) !== e.hash ? 'changed' : e.partial ? 'partial' : 'ok' });
  }
  return { type: 'ledger', has, pending: pend.map(p => ({ id: p.id, kind: p.kind, label: p.label, chars: p.size || (p.text || '').length })),
    resyncs: s ? s.ctx.resyncs : 0, io: s ? { sent: s.sent || 0, recv: s.recv || 0, redactions: s.redactions || 0, timing: s.t || null } : null, trackingPartial: !!(s && s.tracker && s.tracker.partial) };
}

function addPending(s, b) {
  const list = s ? s.ctx.pending : PRE;
  if (b.kind === 'file') {
    const root = s ? s.workdir : process.cwd(), abs = path.resolve(root, String(b.path || ''));
    const m = s && s.matcher; if (m && m.isSecret(path.relative(root, abs))) throw new Error('Protected file: secrets are never sent to AI (see .dsignore)');
    const t = readText(abs);
    if (t == null) throw new Error('Cannot read that file (missing, a folder, or over 2 MB)');
    list.push({ id: 'p' + (++pid), kind: 'file', label: b.path, path: b.path, abs, size: t.length });
  } else {
    const text = String(b.text || '').trim(); if (!text) throw new Error('Note is empty');
    list.push({ id: 'p' + (++pid), kind: 'note', label: text.slice(0, 50), text });
  }
}
function removePending(s, id) { const l = s ? s.ctx.pending : PRE; const i = l.findIndex(p => p.id === id); if (i >= 0) l.splice(i, 1); }

function envSnapshot(s) {
  let list = '';
  try {
    list = fs.readdirSync(s.workdir, { withFileTypes: true }).filter(d => !s.matcher.isSecret(d.name)).slice(0, 60).map(d => {
      if (d.isDirectory()) return d.name + '\\'; let z = 0; try { z = fs.statSync(path.join(s.workdir, d.name)).size; } catch {} return `${d.name} (${z} bytes)`; }).join('\n');
  } catch {}
  let text = `<environment>\nDate: ${new Date().toISOString().slice(0, 10)}\nOS: ${require('./platform').OS_NAME}\nWorking folder: ${s.workdir}\nTop-level contents:\n${list || '(empty)'}\n</environment>`;
  const items = ['folder listing'];
  try {
    const g = require('child_process').spawnSync('git', ['-C', s.workdir, 'status', '-sb', '--porcelain'], { timeout: 3000, encoding: 'utf8', windowsHide: true });
    if (g.status === 0 && g.stdout) { text += `\n<git>\n${g.stdout.split('\n').slice(0, 15).join('\n')}\n</git>`; items.push('git status'); }
  } catch {}
  const proj = [];
  const pj = readText(path.join(s.workdir, 'package.json'));
  if (pj) { try { const j = JSON.parse(pj); const sc = Object.keys(j.scripts || {}); proj.push('Node project' + (sc.length ? ` (npm scripts: ${sc.slice(0, 10).join(', ')})` : '')); } catch { proj.push('Node project'); } }
  if (fs.existsSync(path.join(s.workdir, 'pyproject.toml')) || fs.existsSync(path.join(s.workdir, 'requirements.txt')) || fs.existsSync(path.join(s.workdir, 'setup.py'))) proj.push('Python project (try: python -m pytest)');
  if (fs.existsSync(path.join(s.workdir, 'Cargo.toml'))) proj.push('Rust project (cargo test)');
  if (fs.existsSync(path.join(s.workdir, 'go.mod'))) proj.push('Go project (go test ./...)');
  try { if (fs.readdirSync(s.workdir).some(f => /\.(sln|csproj)$/.test(f))) proj.push('.NET project (dotnet test)'); } catch {}
  if (proj.length) { text += `\n<project-type>${proj.join('; ')}</project-type>`; items.push('project type'); }
  const sk = require('./skills').menu(s.workdir); if (sk) { text += '\n' + sk; items.push('skills'); }
  const mem = readText(path.join(s.workdir, '.dsagent', 'memory.md'));
  if (mem) { text += `\n<project-memory>\n${mem.slice(-2000)}\n</project-memory>`; items.push('project memory'); }
  let budget = 7000;   // keep the first message small: it is your data
  for (const n of ['AGENTS.md', 'CLAUDE.md', 'HANDOFF.md', 'docs/CONTINUE.md', 'README.md']) {
    const abs = path.join(s.workdir, n), t = readText(abs); if (t == null) continue;
    if (budget <= 0) continue;
    const c = t.slice(0, Math.min(2500, budget)); budget -= c.length;
    text += `\n<project-file path="${n}"${t.length > c.length ? ' truncated="true"' : ''}>\n${c}\n</project-file>`;
    noteSeen(s, n, abs, t, c.length, 'env'); items.push(n);
  }
  return { text, items };
}

function contextUpdate(s, emit) {
  let out = '', items = [];
  for (const e of s.ctx.seen.values()) {
    const cur = readText(e.abs);
    if (cur == null) { if (!e.gone) { out += `\n<context-update path="${e.path}" deleted="true"/>`; items.push(e.path + ' (deleted)'); e.gone = true; } continue; }
    if (sha(cur) !== e.hash) {
      const c = cur.slice(0, CTX_FILE);
      out += `\n<context-update path="${e.path}" reason="this file changed since you last saw it; here is its current content"${cur.length > CTX_FILE ? ' truncated="true"' : ''}>\n${c}\n</context-update>`;
      e.hash = sha(cur); e.size = cur.length; e.partial = cur.length > CTX_FILE; e.gone = false; items.push(e.path + ' (changed)');
    }
  }
  for (const p of s.ctx.pending.splice(0)) {
    if (p.kind === 'note') { out += `\n<user-context>\n${p.text}\n</user-context>`; items.push('note: ' + p.label); continue; }
    const t = readText(p.abs);
    if (t == null) { out += `\n<user-file path="${p.path}" unreadable="true"/>`; continue; }
    const c = t.slice(0, CTX_FILE);
    out += `\n<user-file path="${p.path}"${t.length > CTX_FILE ? ' truncated="true"' : ''}>\n${c}\n</user-file>`;
    noteSeen(s, p.path, p.abs, t, c.length, 'pinned'); items.push('file: ' + p.path);
  }
  if (items.length) emit({ type: 'context_sent', items });
  return out;
}
const withContext = (s, text, emit) => { const u = contextUpdate(s, emit); return u ? text + '\n' + u : text; };

// Full prompt to restore a chat that lost its history. compact=true shortens older turns hard (for very long chats).
function resyncPrompt(s, reason, compact) {
  for (const e of s.ctx.seen.values()) if (e.size > 1500) e.partial = true;
  const msgs = s.messages.slice(1), keepFull = compact ? 6 : msgs.length;
  const hist = msgs.map((m, i) => {
    const recent = i >= msgs.length - keepFull;
    const n = recent ? 1800 : 350;
    return (m.role === 'user' ? '[YOU RECEIVED]\n' : '[YOU REPLIED]\n') + clipTo(m.content, n);
  }).join('\n\n');
  const todos = s.todos && s.todos.length ? '\n\nCurrent task list:\n' + s.todos.map(t => `- [${t.done ? 'x' : ' '}] ${t.text}`).join('\n') : '';
  return s.messages[0].content + `\n\n[CONTEXT RESTORED: this chat lost its earlier history (${reason}). Everything so far is below, with long outputs shortened. Continue from the last item, and re-read any file you need in full.]${todos}\n\n` + hist;
}

module.exports = { PRE, newCtx, noteSeen, ledgerFor, addPending, removePending, envSnapshot, contextUpdate, withContext, resyncPrompt, readText, sha, clipTo, CTX_FILE };
