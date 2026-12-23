'use strict';
// Workspace change tracker: remembers file contents so every action's effect (even shell commands) is visible and undoable.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const MAX_FILES = 5000, MAX_FILE = 400 * 1024, MAX_TOTAL = 40 * 1024 * 1024, SCAN_MS = 2500;
const MEDIA = /\.(png|jpe?g|gif|webp|bmp|tiff?|exr|hdr|psd|mp4|mov|mkv|avi|webm|wav|mp3|flac|ogg|m4a|blend\d*|fbx|glb|obj|zip|7z|rar|gz|tar|iso|exe|dll|so|bin|pt|pth|ckpt|safetensors|gguf|onnx|sf2|sfz|pdf)$/i;
const sha = b => crypto.createHash('sha1').update(b).digest('hex');

class Tracker {
  constructor(root, matcher, noiseDirs) { this.root = root; this.m = matcher; this.noise = noiseDirs; this.files = new Map(); this.total = 0; this.partial = false; }
  walk() { // -> Map rel -> {abs,size,mtime}; marks partial when limits were hit
    const out = new Map(), t0 = Date.now(); this.partial = false; const stack = [''];
    while (stack.length) {
      const rel = stack.pop(); let ents; try { ents = fs.readdirSync(path.join(this.root, rel), { withFileTypes: true }); } catch { continue; }
      for (const d of ents) {
        const r = rel ? rel + '/' + d.name : d.name;
        if (d.isDirectory()) { if (!this.noise.has(d.name) && !this.m.isNoiseDir(d.name) && !this.m.isSecret(r)) stack.push(r); continue; }
        if (!d.isFile() || MEDIA.test(d.name) || this.m.isSecret(r)) continue;
        if (out.size >= MAX_FILES || Date.now() - t0 > SCAN_MS) { this.partial = true; return out; }
        try { const st = fs.statSync(path.join(this.root, r)); out.set(r, { abs: path.join(this.root, r), size: st.size, mtime: st.mtimeMs }); } catch {}
      }
    }
    return out;
  }
  init() {
    this.files.clear(); this.total = 0;
    for (const [r, st] of this.walk()) this.files.set(r, this.record(st));
    return this;
  }
  record(st) {
    let buf = null, hash = null;
    if (st.size <= MAX_FILE && this.total + st.size <= MAX_TOTAL) { try { buf = fs.readFileSync(st.abs); hash = sha(buf); this.total += st.size; } catch {} }
    else { try { hash = sha(fs.readFileSync(st.abs)); } catch {} }
    return { size: st.size, mtime: st.mtime, buf, hash };
  }
  // Re-scan and return what changed since the last call: [{path, kind:'created'|'modified'|'deleted', before:Buffer|null, canUndo}]
  diff() {
    const now = this.walk(), changes = [];
    for (const [r, st] of now) {
      const old = this.files.get(r);
      if (!old) { this.files.set(r, this.record(st)); changes.push({ path: r, kind: 'created', before: null, canUndo: true }); continue; }
      if (old.size === st.size && old.mtime === st.mtime) continue;
      const rec = this.record(st);
      if (rec.hash !== old.hash) changes.push({ path: r, kind: 'modified', before: old.buf, canUndo: !!old.buf });
      this.files.set(r, rec);
    }
    if (!this.partial) for (const [r, old] of [...this.files]) if (!now.has(r)) { changes.push({ path: r, kind: 'deleted', before: old.buf, canUndo: !!old.buf }); this.files.delete(r); }
    return changes;
  }
  restore(ch) {
    const abs = path.join(this.root, ch.path);
    if (ch.kind === 'created') { try { fs.unlinkSync(abs); } catch {} }
    else if (ch.before) { fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, ch.before); }
    else throw new Error('No backup was kept for ' + ch.path + ' (file too large or tracking limit reached)');
    this.diff(); // absorb the restore so it is not reported as a new change
  }
}
module.exports = { Tracker };
