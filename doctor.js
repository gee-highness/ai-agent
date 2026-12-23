'use strict';
// Setup checker: node doctor.js. Looks only at this computer; uses no internet.
const { spawnSync } = require('child_process');
const has = (cmd, args = ['--version']) => { const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 8000, windowsHide: true }); return r.status === 0 ? (r.stdout || r.stderr).trim().split('\n')[0] : null; };

const rows = [
  ['Node 18 or newer (required)', +process.versions.node.split('.')[0] >= 18 ? process.version : null],
  ['git (for checkpoints)', has('git')],
  ['Ollama (for free local models)', has('ollama')],
  ['Python (for Python projects)', has('python') || has('python3')]
];
for (const [name, found] of rows) console.log((found ? 'ok      ' : 'missing ') + name + (found ? ': ' + found : ''));
process.exit(rows[0][1] ? 0 : 1);
