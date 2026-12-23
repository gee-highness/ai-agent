'use strict';
// Where the agent runs: Windows (PowerShell) or a POSIX shell (Termux on Android, Linux, macOS).
// DS_SHELL=sh forces the POSIX path on any machine (used by the tests).
const fs = require('fs'), os = require('os'), path = require('path');
const IS_WIN = process.platform === 'win32' && process.env.DS_SHELL !== 'sh';
const IS_TERMUX = /com\.termux/.test(process.env.PREFIX || '') || !!process.env.TERMUX_VERSION;
const SHELL = IS_WIN ? 'powershell.exe' : (['/data/data/com.termux/files/usr/bin/bash', '/bin/bash', '/usr/bin/bash'].find(p => fs.existsSync(p)) || (process.env.DS_SHELL === 'sh' ? 'bash' : 'sh'));
const OS_NAME = IS_WIN ? 'Windows 11, PowerShell' : IS_TERMUX ? 'Android (Termux), bash' : `${os.type()}, bash`;
function defaultDir() {
  if (IS_WIN) return '';
  for (const d of [path.join(os.homedir(), 'storage', 'shared'), os.homedir()]) { try { if (fs.statSync(d).isDirectory()) return d; } catch {} }
  return process.cwd();
}
module.exports = { IS_WIN, IS_TERMUX, SHELL, OS_NAME, defaultDir };
