'use strict';
// Skills: small markdown playbooks the agent can load on demand. Built-in ones live in ./skills, project ones in <folder>/.dsagent/skills.
const fs = require('fs'), path = require('path');
const BUILTIN = path.join(__dirname, '..', 'skills');
const MAX_BODY = 6000;

function parse(text, fallbackName) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  const meta = {}, body = m ? m[2] : text;
  if (m) for (const l of m[1].split(/\r?\n/)) { const k = /^(\w[\w-]*):\s*(.*)$/.exec(l); if (k) meta[k[1]] = k[2].trim().replace(/^["']|["']$/g, ''); }
  const name = (meta.name || fallbackName || '').toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40);
  return name ? { name, description: (meta.description || '').slice(0, 200), icon: (meta.icon || '✨').slice(0, 4), placeholder: (meta.placeholder || '').slice(0, 120), data: meta.data === 'internet' ? 'internet' : 'none', mode: /^(plan|ask|auto)$/.test(meta.mode) ? meta.mode : '', steps: (body.match(/^\s*\d+\.\s/gm) || []).length, body: body.trim(), meta } : null;
}
function scan(dir, source) {
  const out = [];
  let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const d of ents) {
    let f = null;
    if (d.isDirectory()) f = path.join(dir, d.name, 'SKILL.md'); else if (/\.md$/i.test(d.name)) f = path.join(dir, d.name);
    if (!f) continue;
    try { const s = parse(fs.readFileSync(f, 'utf8'), d.isDirectory() ? d.name : d.name.replace(/\.md$/i, '')); if (s) out.push({ ...s, source, file: f }); } catch {}
  }
  return out;
}
function list(workdir) { // project skills override built-in ones of the same name
  const map = new Map();
  for (const s of scan(BUILTIN, 'built-in')) map.set(s.name, s);
  if (workdir) for (const s of scan(path.join(workdir, '.dsagent', 'skills'), 'project')) map.set(s.name, s);
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}
const get = (workdir, name) => list(workdir).find(s => s.name === String(name || '').toLowerCase().trim()) || null;
function menu(workdir) {
  const l = list(workdir); if (!l.length) return '';
  let t = '<skills>\nPlaybooks you can load with <skill name="..."/> before starting a matching task:\n';
  for (const s of l) { const line = `- ${s.name}: ${s.description}\n`; if (t.length + line.length > 1400) break; t += line; }
  return t + '</skills>';
}
function save(workdir, o) {
  const name = String(o.name || '').toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  if (!name) throw new Error('Give the skill a short name (letters, numbers, dashes).');
  if (!String(o.body || '').trim()) throw new Error('Write the steps the agent should follow.');
  const one = x => String(x || '').replace(/[\r\n]+/g, ' ').trim();
  const f = path.join(workdir, '.dsagent', 'skills', name, 'SKILL.md');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `---\nname: ${name}\ndescription: ${one(o.description)}\nicon: ${one(o.icon) || '✨'}\nplaceholder: ${one(o.placeholder)}\ndata: ${o.data === 'internet' ? 'internet' : 'none'}\nmode: ${one(o.mode)}\n---\n${String(o.body).trim()}\n`);
  return name;
}
const pub = s => ({ name: s.name, description: s.description, icon: s.icon, placeholder: s.placeholder, data: s.data, mode: s.mode, steps: s.steps, source: s.source });
module.exports = { list, get, menu, save, pub, MAX_BODY };
