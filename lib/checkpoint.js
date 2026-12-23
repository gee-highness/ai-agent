'use strict';
// Saves the tracked files of a git project under refs/agent/<task id> without touching the working tree.
const { spawnSync } = require('child_process');

function checkpoint(dir, id) {
  const git = (...a) => spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8', timeout: 8000, windowsHide: true });
  const made = git('stash', 'create');
  if (made.status !== 0) return null;
  const hash = (made.stdout || '').trim() || String(git('rev-parse', 'HEAD').stdout || '').trim();
  if (!/^[0-9a-f]{40,64}$/.test(hash)) return null;
  return git('update-ref', 'refs/agent/' + id, hash).status === 0 ? hash : null;
}
// Puts tracked files back as they were when the task started. The current state is saved first.
function rollback(dir, id) {
  if (!/^[\w-]+$/.test(String(id))) throw new Error('Open a task first.');
  const git = (...a) => spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8', timeout: 20000, windowsHide: true });
  if (git('rev-parse', '--verify', 'refs/agent/' + id).status !== 0) throw new Error('This task has no checkpoint.');
  const backup = id + '-before-rollback-' + Date.now();
  if (!checkpoint(dir, backup)) throw new Error('Could not save the current files, so nothing was changed.');
  const r = git('restore', '--source=refs/agent/' + id, '--worktree', '--', '.');
  if (r.status !== 0) throw new Error((r.stderr || 'git restore failed').trim().slice(0, 300));
  return 'Tracked files restored to the start of the task. The previous state is saved as refs/agent/' + backup + '.';
}
module.exports = { checkpoint, rollback };
