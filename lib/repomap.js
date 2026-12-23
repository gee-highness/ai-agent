'use strict';
// Short map of the project, files most related to the task first. Secret and noise paths are skipped.
const fs = require('fs'), path = require('path');
const CODE = /\.(js|mjs|cjs|ts|tsx|jsx|py|ps1|sh|go|rs|java|cs|c|h|cpp|html|css)$/i;
const SYM = /^\s*(?:export\s+)?(?:async\s+)?(?:function|class|def|fn|func)\s+([A-Za-z_][\w-]*)/gm;

function repoMap(root, task, matcher, noise, limit = 1500) {
  const words = [...new Set(String(task || '').toLowerCase().match(/[a-z_]{3,}/g) || [])];
  const found = [], stack = [''], t0 = Date.now();
  while (stack.length && found.length < 400 && Date.now() - t0 < 1500) {
    const dir = stack.pop(); let ents; try { ents = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { continue; }
    for (const d of ents) {
      const rel = dir ? dir + '/' + d.name : d.name;
      if (d.isDirectory()) { if (!noise.has(d.name) && !matcher.isNoiseDir(d.name) && !matcher.isSecret(rel)) stack.push(rel); continue; }
      if (!d.isFile() || !CODE.test(d.name) || matcher.isSecret(rel)) continue;
      let text = ''; try { const f = path.join(root, rel); if (fs.statSync(f).size < 200000) text = fs.readFileSync(f, 'utf8'); } catch {}
      const syms = [...text.matchAll(SYM)].map(m => m[1]);
      const score = words.reduce((n, w) => n + (rel.toLowerCase().includes(w) ? 3 : 0) + (syms.some(s => s.toLowerCase().includes(w)) ? 2 : 0), 0);
      found.push({ rel, syms, score });
    }
  }
  found.sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel));
  let out = '';
  for (const f of found) {
    const line = f.rel + (f.syms.length ? ': ' + f.syms.slice(0, 8).join(', ') : '') + '\n';
    if (out.length + line.length > limit) break;
    out += line;
  }
  return out ? '\n\nProject files (most related first):\n' + out : '';
}
module.exports = { repoMap };
