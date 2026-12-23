'use strict';
// Benchmark a local model on fixed tasks: node bench.js qwen2.5-coder:7b   (needs Ollama running)
const { spawnSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const model = process.argv[2];
if (!model) { console.error('Usage: node bench.js <ollama model name>'); process.exit(2); }

const read = (d, f) => { try { return fs.readFileSync(path.join(d, f), 'utf8'); } catch { return ''; } };
const tasks = [
  { name: 'create a file', setup: {}, task: 'Create hello.txt containing exactly the word hello.', pass: d => read(d, 'hello.txt').trim() === 'hello' },
  { name: 'fix a bug', setup: { 'add.js': 'module.exports = (a, b) => a - b;\n' }, task: 'add.js should add two numbers. Fix it.', pass: d => spawnSync('node', ['-e', "process.exit(require('./add')(2,3)===5?0:1)"], { cwd: d, timeout: 8000 }).status === 0 },
  { name: 'rename', setup: { 'n.js': 'const oldName = 1;\nconsole.log(oldName);\n' }, task: 'Rename oldName to newName in n.js.', pass: d => /newName/.test(read(d, 'n.js')) && !/oldName/.test(read(d, 'n.js')) }
];

let passed = 0;
for (const t of tasks) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bench-'));
  for (const [f, c] of Object.entries(t.setup)) fs.writeFileSync(path.join(dir, f), c);
  const t0 = Date.now();
  spawnSync('node', [path.join(__dirname, 'cli.js'), 'run', t.task, '--dir', dir, '--provider', 'ollama', '--model', model, '--timeout', '300', '--quiet'], { timeout: 330000 });
  const ok = t.pass(dir); if (ok) passed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${t.name}  ${Math.round((Date.now() - t0) / 1000)} s`);
}
console.log(`${passed} of ${tasks.length} passed with ${model}`);
