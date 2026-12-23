'use strict';
// Move committed work between devices with a file, no internet: node handoff.js save|load <file>
const path = require('path');
const { spawnSync } = require('child_process');

const [action, file] = process.argv.slice(2);
const git = (...a) => {
  const r = spawnSync('git', a, { stdio: 'inherit', windowsHide: true });
  if (r.status !== 0) process.exit(1);
};
if (!file || !['save', 'load'].includes(action)) {
  console.log('Run inside your project: node handoff.js save|load <file>');
  process.exit(2);
}
if (action === 'save') {
  git('bundle', 'create', path.resolve(file), 'HEAD');
  console.log('Saved. Uncommitted changes are not included.');
} else {
  const ref = 'refs/handoff/' + Date.now();
  git('fetch', path.resolve(file), 'HEAD:' + ref);
  console.log('Loaded as ' + ref + '. Your files are unchanged. To use it: git merge ' + ref);
}
