'use strict';
// AI website provider: drives a real Edge/Chrome window (own profile, you sign in yourself) over the DevTools protocol.
// We type into the chat box and read replies. We never see your password or token. Zero dependencies (Node's built-in WebSocket).
const fs = require('fs'), path = require('path');
const { spawn } = require('child_process');
const { parseActions } = require('./protocol');
const L = require('./ledger');

const DS = {
  url: process.env.DS_URL || 'https://chat.deepseek.com/', port: +process.env.DS_CDP_PORT || 9333,
  input: 'textarea#chat-input, textarea[placeholder], textarea',
  msg: '.ds-markdown, div[class*="markdown"]',
  send: '[role=button].ds-button--primary.ds-button--filled',
  toggle: '.ds-toggle-button',
  settleMs: +process.env.DS_SETTLE || 6000, pollMs: 600,
  chatLimit: +process.env.DS_CHAT_LIMIT || 110000        // chars sent+received before we continue in a fresh chat
};
const LOGIN_URL = /sign_in|signin|login|accounts\.google|oauth|auth0|appleid/i;
const BLOCKED = 'server is busy|too many requests|rate limit|verify you are human|are you a robot|captcha|unusual traffic|try again later';
const sleep = ms => new Promise(r => setTimeout(r, ms));

function create({ emit }) {
  let web = null, idleSig = null;

  function findBrowser() {
    const c = [process.env.DS_BROWSER, 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe')].filter(Boolean);
    return c.find(f => fs.existsSync(f));
  }
  const getJson = async p => (await fetch(`http://127.0.0.1:${DS.port}${p}`)).json();
  const cdpUp = async () => { try { await getJson('/json/version'); return true; } catch { return false; } };

  async function ensureWeb() {
    if (web && web.cdp.open && await cdpUp()) return web;
    if (!(await cdpUp())) {
      const exe = findBrowser(); if (!exe) throw new Error('No Edge or Chrome found. Set DS_BROWSER to its .exe path.');
      const profile = process.env.DS_PROFILE || path.join(__dirname, '..', 'browser-profile');
      const proc = spawn(exe, [`--remote-debugging-port=${DS.port}`, '--remote-allow-origins=*', `--user-data-dir=${profile}`,
        '--no-first-run', '--no-default-browser-check', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-background-timer-throttling',
        '--window-size=1100,900', ...(process.env.DS_HEADLESS ? ['--headless=new'] : []), DS.url], { detached: true, stdio: 'ignore' });
      proc.unref();
      for (let i = 0; i < 60 && !(await cdpUp()); i++) await sleep(500);
      if (!(await cdpUp())) throw new Error('The browser did not start with remote debugging.');
    }
    const tabs = (await getJson('/json')).filter(t => t.type === 'page');
    const tab = tabs.find(t => /deepseek\.com/.test(t.url)) || tabs[0];
    if (!tab) throw new Error('No browser tab found');
    const ws = new WebSocket(tab.webSocketDebuggerUrl); let id = 0; const wait = new Map();
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('Cannot attach to the browser tab')); });
    const cdp = { open: true, ws, send(method, params = {}) { return new Promise((res, rej) => { const i = ++id; const t = setTimeout(() => { wait.delete(i); rej(new Error('Browser did not answer ' + method + ' within 40s')); }, 40000); wait.set(i, { res: v => { clearTimeout(t); res(v); }, rej: e => { clearTimeout(t); rej(e); } }); ws.send(JSON.stringify({ id: i, method, params })); }); } };
    ws.onmessage = e => { const m = JSON.parse(e.data); const w = m.id && wait.get(m.id); if (w) { wait.delete(m.id); m.error ? w.rej(new Error(m.error.message)) : w.res(m.result); } };
    ws.onclose = () => { cdp.open = false; };
    web = { cdp };
    // The window may sit behind other apps: without this the page is throttled, ignores keys and renders nothing.
    await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
    await cdp.send('Page.bringToFront').catch(() => {});
    if (!tab.url.startsWith(new URL(DS.url).origin)) await cdp.send('Page.navigate', { url: DS.url });
    return web;
  }
  async function ev(expr) {
    const r = await web.cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error('page script error: ' + (r.exceptionDetails.text || ''));
    return r.result.value;
  }
  async function clickAt(x, y) {
    await web.cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    for (const type of ['mousePressed', 'mouseReleased']) await web.cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
  }

  const SIGNED_IN = `(()=>{if(${LOGIN_URL}.test(location.href)||!location.href.startsWith(${JSON.stringify(new URL(DS.url).origin)}))return false;
    if(!document.querySelector(${JSON.stringify(DS.input)}))return false;
    return !/(^|\\n)\\s*(Log in|Login|Sign up|Sign in)\\s*(\\n|$)/i.test(document.body.innerText)})()`;
  const STATE = `(()=>{const m=[...document.querySelectorAll(${JSON.stringify(DS.msg)})],l=m[m.length-1];
    const b=[...document.querySelectorAll(${JSON.stringify(DS.send)})].pop(),d=b&&b.querySelector('path');
    const body=document.body.innerText,bl=body.match(new RegExp(${JSON.stringify(BLOCKED)},'i'));
    return {n:m.length,text:l?l.innerText:'',pres:l?[...l.querySelectorAll('pre')].map(p=>p.innerText):[],
      sig:d?(d.getAttribute('d')||'').slice(0,14):null,blocked:bl?bl[0]:null,ta:((document.querySelector(${JSON.stringify(DS.input)})||{}).value||'').length,path:location.pathname}})()`;

  async function waitSignedIn(s, aborted) {
    let warned = false;
    for (let i = 0; ; i++) {
      aborted();
      if (await ev(SIGNED_IN)) break;
      if (!warned) { warned = true; emit({ type: 'login_needed' }); }
      if (i > 900) throw new Error('Timed out waiting for you to sign in to AI.');
      await sleep(1000);
    }
    if (warned) emit({ type: 'login_ok' });
  }

  // Deep thinking / Smart Search are ON by default on the site. Set them the way this session wants.
  async function applyToggles(s) {
    const want = { 'Deep thinking': !!(s.opts && s.opts.think), 'Smart Search': !!(s.opts && s.opts.search) }, report = {};
    for (const [label, on] of Object.entries(want)) {
      const info = await ev(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(DS.toggle)})].find(x=>x.innerText.trim()===${JSON.stringify(label)});if(!e)return null;const r=e.getBoundingClientRect();return {sel:e.className.includes('--selected'),x:r.x+r.width/2,y:r.y+r.height/2}})()`);
      if (!info) { report[label] = 'not found'; continue; }
      if (info.sel !== on) { await clickAt(info.x, info.y); await sleep(400); }
      report[label] = on ? 'on' : 'off';
    }
    return report;
  }

  async function ask(s) {
    for (let attempt = 0; ; attempt++) {
      try { return await askOnce(s); }
      catch (e) {
        if (e.message === 'RESEND' && attempt < 3) continue;
        if (attempt < 2 && /page script error|Cannot attach|WebSocket|Target closed|Session with given id|Inspected target/i.test(e.message)) { emit({ type: 'note', text: 'Lost contact with the browser window; reconnecting...' }); web = null; await sleep(1500); continue; }
        throw e;
      }
    }
  }

  async function askOnce(s) {
    await ensureWeb();
    const aborted = () => { if (s.abort.signal.aborted) throw new Error('Stopped by user'); };
    let fresh = !s.webStarted;
    // Fresh chat for the first message, but never navigate away from a sign-in page the user is in the middle of
    if (fresh) {
      const href = await ev('location.href');
      if (href.startsWith(new URL(DS.url).origin) && !LOGIN_URL.test(href)) { await web.cdp.send('Page.navigate', { url: DS.url }); await sleep(2500); }
    }
    await waitSignedIn(s, aborted);

    const first = !s.webStarted;
    let reason = first ? null : s.resync;
    const asked = !!reason;
    if (!first && !reason) { // did the chat in the browser lose our history?
      const now = await ev(STATE);
      if (now.path !== s.webChat) reason = 'a different chat is open in the browser';
      else if (now.n < s.webMd) reason = 'messages disappeared from the chat';
      else if ((s.webChars || 0) > DS.chatLimit) { reason = 'the chat grew long, so this continues in a fresh chat with a compact history'; s.resyncCompact = true; }
    }
    if (asked || (reason && /grew long/.test(reason))) { await web.cdp.send('Page.navigate', { url: DS.url }); await sleep(2500); await waitSignedIn(s, aborted); fresh = true; }
    if (first || fresh) await applyToggles(s);

    const prompt = first ? s.messages.map(m => m.role === 'system' ? m.content : '\n\n' + m.content).join('') : reason ? L.resyncPrompt(s, reason, !!s.resyncCompact) : s.messages[s.messages.length - 1].content;
    const before = (await ev(STATE)).n;
    await ev(`(()=>{const t=document.querySelector(${JSON.stringify(DS.input)});t.focus();t.select&&t.select();return true})()`);
    await web.cdp.send('Input.insertText', { text: prompt });
    await sleep(500);
    if (!idleSig) { const st = await ev(STATE); if (st.sig) idleSig = st.sig; }   // learn what the idle "send" arrow looks like
    for (const type of ['keyDown', 'keyUp']) await web.cdp.send('Input.dispatchKeyEvent', { type, key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: type === 'keyDown' ? '\r' : undefined });
    await sleep(1500);
    if ((await ev(STATE)).ta > 0) { // Enter did nothing: click the Send button
      const pos = await ev(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(DS.send)})].pop();if(!b)return null;const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
      if (pos) await clickAt(pos.x, pos.y);
    }
    if (reason) { s.resync = null; s.resyncCompact = false; s.webChars = 0; s.ctx.resyncs++; emit({ type: 'context_resync', reason }); }
    s.webChars = (s.webChars || 0) + prompt.length;
    console.log(new Date().toISOString().slice(11,19) + ' [web] prompt sent, chars=' + prompt.length);
    emit({ type: 'status', status: 'running', note: 'Waiting for AI to answer...' });

    // wait for AI to start, then until it is really finished (send button back to idle AND text stable)
    const t0 = Date.now(); let started = false, genSeen = false, idle = 0, stable = 0, last = '', cur = null, lastPartial = 0, warnedBlock = false;
    for (;;) {
      aborted(); await sleep(DS.pollMs);
      cur = await ev(STATE);
      if (cur.n <= before && LOGIN_URL.test(await ev('location.href'))) { await waitSignedIn(s, aborted); throw new Error('RESEND'); }
      const gen = !!(idleSig && cur.sig && cur.sig !== idleSig); if (gen) genSeen = true;
      if (cur.blocked && cur.n <= before && !warnedBlock) { warnedBlock = true; emit({ type: 'blocked', reason: cur.blocked }); }
      if (!started) {
        if (cur.n > before || gen) started = true;
        else { if (Date.now() - t0 > 300000) throw new Error('AI did not start answering within 5 minutes' + (cur.blocked ? ` (the page says: "${cur.blocked}")` : ' (rate limit, CAPTCHA, or the chat box lost focus?)')); continue; }
      }
      const txt = cur.pres.join('\n') + '|' + cur.text;
      if (txt === last) stable += DS.pollMs; else { stable = 0; last = txt; }
      if (Date.now() - lastPartial > 1200 && cur.text) { lastPartial = Date.now(); emit({ type: 'partial', text: (cur.text || '').slice(-1500), thinking: gen }); }
      if (cur.n > before && cur.text) {
        if (idleSig && genSeen) { if (!gen) { if (++idle >= 3 && stable >= 1500) break; } else idle = 0; }
        else if (stable >= DS.settleMs) break;               // fallback when the send button could not be read
      }
      if (Date.now() - t0 > 900000) throw new Error('AI took over 15 minutes to answer');
    }
    const body = st => st.pres.length && /<(run|write|edit|read|grep|glob|bg|ask|todo|done)\b/.test(st.pres.join('\n')) ? st.pres.join('\n') : st.text;
    // an action tag that is not closed yet means the reply may still be arriving: give it a little longer
    for (let extra = 0; extra < 20 && parseActions(body(cur)).incomplete.length; extra++) { aborted(); await sleep(1000); const nx = await ev(STATE); if (nx.text === cur.text) continue; cur = nx; extra = 0; }
    console.log(new Date().toISOString().slice(11,19) + ' [web] reply complete, chars=' + (cur.text||'').length + ' gen=' + genSeen + ' idleSig=' + idleSig);
    s.webStarted = true; s.webChat = cur.path; s.webMd = cur.n;
    const out = body(cur); s.webChars += out.length;
    emit({ type: 'partial_end' });
    return out;
  }

  // Connection self-check for the UI "Check connection" button
  async function doctor(s) {
    const checks = []; const add = (name, ok, detail) => checks.push({ name, ok, detail });
    const exe = findBrowser(); add('Edge or Chrome installed', !!exe, exe || 'Set DS_BROWSER to the browser .exe');
    if (!exe) return checks;
    try { await ensureWeb(); add('Browser window reachable', true, 'remote-debugging port ' + DS.port); } catch (e) { add('Browser window reachable', false, e.message); return checks; }
    const href = await ev('location.href'); add('On deepseek.com', href.startsWith(new URL(DS.url).origin), new URL(href).host + new URL(href).pathname.slice(0, 20));
    const si = await ev(SIGNED_IN); add('Signed in', si, si ? 'chat box present, no login button' : 'Sign in in the browser window that opened');
    if (!si) return checks;
    const st = await ev(STATE);
    add('Chat box found', await ev(`!!document.querySelector(${JSON.stringify(DS.input)})`), DS.input.split(',')[0]);
    add('Send button found', !!st.sig, st.sig ? 'icon signature ' + st.sig : 'selector ' + DS.send + ' matched nothing');
    const t = await ev(`[...document.querySelectorAll(${JSON.stringify(DS.toggle)})].map(e=>e.innerText.trim()+':'+(e.className.includes('--selected')?'on':'off')).join(', ')`);
    add('Deep thinking / Smart Search toggles', /Deep thinking/.test(t) && /Smart Search/.test(t), t || 'not found');
    add('No rate-limit / CAPTCHA notice', !st.blocked, st.blocked ? `page says "${st.blocked}"` : 'clear');
    return checks;
  }
  async function close() { try { if (web && web.cdp.open) await web.cdp.send('Browser.close'); } catch {} web = null; }
  return { ask, doctor, close, DS };
}
module.exports = { create };
