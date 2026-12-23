'use strict';
const { app, BrowserWindow, Tray, Menu, dialog } = require('electron');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs'), path = require('path'), http = require('http');

const PORT = 4317, URL_ = `http://127.0.0.1:${PORT}`;
let win, tray, server, quitting = false;

const payload = () => app.isPackaged ? path.join(process.resourcesPath, 'payload') : path.join(__dirname, '..');
function runtime() { // packaged: run from a writable copy
  if (!app.isPackaged) return payload();
  const dir = path.join(app.getPath('userData'), 'runtime-' + app.getVersion());
  if (!fs.existsSync(path.join(dir, 'server.js'))) fs.cpSync(payload(), dir, { recursive: true });
  return dir;
}
const ping = () => new Promise(res => { http.get(URL_ + '/manifest.webmanifest', r => { r.resume(); res(r.statusCode === 200); }).on('error', () => res(false)); });
async function startServer() {
  if (await ping()) throw new Error(`Port ${PORT} is already in use. Close the other AI Agent first.`);
  const dir = runtime();
  server = spawn(process.execPath, [path.join(dir, 'server.js')], { cwd: dir, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', PORT: String(PORT) }, stdio: 'ignore', windowsHide: true });
  for (let i = 0; i < 60; i++) { if (await ping()) return; await new Promise(r => setTimeout(r, 250)); }
  throw new Error('The server did not start.');
}
function stopServer() {
  if (!server || server.exitCode !== null) return;
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(server.pid), '/T', '/F'], { windowsHide: true });
  else server.kill('SIGTERM');
}
const show = () => { if (win) { win.show(); win.focus(); } };

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', show);
  app.on('before-quit', () => { quitting = true; stopServer(); });
  app.on('activate', show);
  app.whenReady().then(async () => {
    try { await startServer(); } catch (e) { dialog.showErrorBox('AI Agent', e.message); return app.quit(); }
    win = new BrowserWindow({ width: 1320, height: 880, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); } });
    win.loadURL(URL_);
    tray = new Tray(path.join(payload(), 'public', 'icon-192.png'));
    tray.setToolTip('AI Agent');
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open', click: show }, { label: 'Quit', click: () => app.quit() }]));
    tray.on('click', show);
  });
}
