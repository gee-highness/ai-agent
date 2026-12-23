'use strict';
// Try a task on its own git branch, then accept (merge) or discard (stash, so nothing is lost).
const { spawnSync } = require('child_process');

function trial(dir, action) {
  const git = (...a) => {
    const r = spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8', timeout: 20000, windowsHide: true });
    if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'git failed').trim().slice(0, 300));
    return r.stdout.trim();
  };
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  const on = branch.startsWith('agent-trial/');
  const dirty = () => !!git('status', '--porcelain', '--', '.', ':!.dsagent');
  if (action === 'start') {
    if (on) throw new Error('A trial is already open.');
    if (branch === 'HEAD') throw new Error('Check out a branch first.');
    if (dirty()) throw new Error('Commit or stash your own changes first, so they are not mixed with the trial.');
    const name = 'agent-trial/' + Date.now();
    git('checkout', '-b', name);
    git('config', 'branch.' + name + '.agentbase', branch);
    return 'Trial started on ' + name + '.';
  }
  if (!on) throw new Error('No trial is open.');
  const base = git('config', 'branch.' + branch + '.agentbase');
  if (action === 'accept') {
    if (dirty()) { git('add', '-A', '--', '.', ':!.dsagent'); git('commit', '-m', 'Agent trial'); }
    git('checkout', base);
    git('merge', '--no-ff', '-m', 'Accept agent trial', branch);
    git('branch', '-d', branch);
    return 'Trial merged into ' + base + '.';
  }
  if (action === 'discard') {
    if (dirty()) git('stash', 'push', '-u', '-m', 'Discarded ' + branch, '--', '.', ':!.dsagent');
    git('checkout', base);
    return 'Back on ' + base + '. The trial is kept on ' + branch + ' (unsaved changes are in git stash).';
  }
  throw new Error('Unknown trial action.');
}
module.exports = { trial };
