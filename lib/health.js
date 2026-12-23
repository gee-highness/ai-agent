'use strict';
// Warnings before commands: little free disk space, or (Termux with Termux:API) a low battery.
const fs = require('fs');
const { spawnSync } = require('child_process');
const { IS_TERMUX } = require('./platform');

function warnings(dir) {
  const out = [];
  try { const d = fs.statfsSync(dir), free = d.bavail * d.bsize; if (free < 1e9) out.push('Low storage: ' + Math.round(free / 1e6) + ' MB free.'); } catch {}
  if (IS_TERMUX) {
    try {
      const b = JSON.parse(spawnSync('termux-battery-status', [], { encoding: 'utf8', timeout: 4000 }).stdout);
      if (b.percentage < 20 && b.plugged === 'UNPLUGGED') out.push('Low battery: ' + b.percentage + '%. Plug in before long commands.');
    } catch {}
  }
  return out;
}
module.exports = { warnings };
