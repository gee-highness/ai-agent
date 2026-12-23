'use strict';
// Runs every offline suite in parallel (about 1-2 minutes). Usage: node test/all.js
const { spawn } = require('child_process'), path = require('path');
const runs = [['features', { }, 'features.js'], ['core', { PART: 'core' }, 'run-tests.js'], ['web', { PART: 'web' }, 'run-tests.js']];
let bad = 0;
Promise.all(runs.map(([n, env, f]) => new Promise(res => {
  let out = ''; const p = spawn('node', [path.join(__dirname, f)], { env: { ...process.env, ...env } });
  p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d);
  p.on('close', c => { const m = out.match(/(\d+) passed, (\d+) failed/); console.log(n.padEnd(9), m ? m[0] : 'NO RESULT (exit ' + c + ')'); if (!m || +m[2] || c) { bad++; console.log(out.split('\n').filter(l => /FAIL|ERROR/.test(l)).join('\n')); } res(); });
}))).then(() => process.exit(bad ? 1 : 0));
