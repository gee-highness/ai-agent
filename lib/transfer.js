'use strict';
// Move a saved task between devices as one JSON file, and edit a project's notes, check command and protected list.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const store = require('./store');
const CARD = { notes: 'notes.md', check: 'check.txt', protected: 'protected.txt' };

function exportTask(id) { return { format: 'ai-agent-task', task: store.loadSession(id) }; }

function importTask(data, workdir) {
  const t = data && data.format === 'ai-agent-task' && data.task;
  if (!t || !Array.isArray(t.messages) || !Array.isArray(t.log)) throw new Error('This is not an exported task.');
  if (!workdir || !fs.existsSync(workdir)) throw new Error('Pick the working folder first.');
  const id = 'imp-' + crypto.randomBytes(6).toString('hex');
  // The file may come from someone else: keep no server address, model or automatic mode from it
  store.saveSession({
    id, title: String(t.title || 'Imported task').slice(0, 120), workdir: path.resolve(workdir), provider: { kind: 'manual' }, mode: 'ask',
    created: Date.now(), status: 'idle', opts: {}, todos: Array.isArray(t.todos) ? t.todos : [], messages: t.messages, sent: 0, recv: 0
  }, t.log);
  return id;
}

function readCard(dir) {
  const out = {};
  for (const [k, f] of Object.entries(CARD)) { try { out[k] = fs.readFileSync(path.join(dir, '.dsagent', f), 'utf8'); } catch { out[k] = ''; } }
  return out;
}
function saveCard(dir, card) {
  if (!dir || !fs.existsSync(dir)) throw new Error('Pick the working folder first.');
  fs.mkdirSync(path.join(dir, '.dsagent'), { recursive: true });
  for (const [k, f] of Object.entries(CARD)) if (typeof card[k] === 'string') fs.writeFileSync(path.join(dir, '.dsagent', f), card[k].slice(0, 20000));
}
module.exports = { exportTask, importTask, readCard, saveCard };
