'use strict';
// Safety layer. IMPORTANT: this is a guard-rail made of pattern checks, not a sandbox. Keep "Ask me first" on for untrusted tasks.
const path = require('path');
const fs = require('fs');

const lower = s => s.toLowerCase();
function inside(root, p) {
  const r = path.resolve(root), full = path.resolve(r, p);
  return (lower(full) === lower(r) || lower(full).startsWith(lower(r) + path.sep)) ? full : null;
}
const isInside = (root, full) => lower(path.resolve(full)) === lower(path.resolve(root)) || lower(path.resolve(full)).startsWith(lower(path.resolve(root)) + path.sep);

// ---------- protected (secret) files: never read, searched, tracked or sent to AI ----------
const SECRET_GLOBS = ['.env', '.env.*', '*.env', '*.pem', '*.key', '*.pfx', '*.p12', '*.kdbx', '*.keystore', '*.jks', 'id_rsa*', 'id_ed25519*', 'id_ecdsa*',
  'credentials', 'credentials.*', 'secrets', 'secrets.*', '*.secret', '*.secrets', '.npmrc', '.pypirc', '.netrc', '.git-credentials', 'token', 'token.txt', '.token', '*.token'];
const SECRET_DIRS = ['browser-profile', '.ssh', '.aws', '.gnupg', '.azure'];
const NOISE_DIRS = new Set(['node_modules', '.git', '.dsagent', '__pycache__', '.venv', 'venv', 'dist', 'build', '.next', 'target', '.cache', '.idea', '.vs', 'orchestra', 'renders', 'frames', 'samples', '.work-cache']);
function globToRe(g) { return new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/\\\\]*').replace(/\?/g, '.') + '$', 'i'); }
const SECRET_RES = SECRET_GLOBS.map(globToRe);

function loadIgnore(root) { // .dsignore: one glob per line (basename or folder name), '#' comments
  const extra = [];
  try { for (const l of fs.readFileSync(path.join(root, '.dsignore'), 'utf8').split(/\r?\n/)) { const t = l.trim(); if (t && !t.startsWith('#')) extra.push(globToRe(t.replace(/\/+$/, ''))); } } catch {}
  return extra;
}
function makeMatcher(root) {
  const extra = loadIgnore(root);
  const base = rel => rel.split(/[\\/]/).filter(Boolean);
  return {
    isSecret(rel) { const parts = base(rel); if (!parts.length) return false; if (parts.some(p => SECRET_DIRS.includes(lower(p)))) return true;
      return parts.some((p, i) => (i === parts.length - 1 ? SECRET_RES.some(r => r.test(p)) : false) || extra.some(r => r.test(p))); },
    isNoiseDir(name) { return NOISE_DIRS.has(name) || SECRET_DIRS.includes(lower(name)); }
  };
}

// ---------- command risk ----------
// Renders, training and generation: the owner's rule is AC power only and only with an explicit OK.
const HEAVY = /\b(blender(\.exe)?|ffmpeg|handbrake|photogen\s+(render|draft|models)|essay(\.cjs)?\s+(render|final|stills|stills-all)|stills-all(\.ps1)?|train(ing)?[\w.-]*\.py|python3?\s+[^\n]*\b(train|render|generate)\w*\.py|whisper|piper|stable-?diffusion|comfyui|ollama\s+(run|pull|create))\b/i;
const isHeavy = c => HEAVY.test(c || '');
function riskOf(a, ctx) {
  if (a.kind !== 'run') return null;
  const c = a.cmd || '';
  if (isHeavy(c)) return 'Heavy job (render, training or generation): needs your OK and AC power';
  if (/\b(curl|wget|iwr|irm|Invoke-WebRequest|Invoke-RestMethod|Start-BitsTransfer|Test-NetConnection|ping|nslookup)\b|\bnpm\s+(i|install|ci|update|publish)\b|\bpkg\s+(install|update|upgrade)\b|\bapt(-get)?\s+(install|update|upgrade)\b|\bnpx\b|\byarn\s+(add|install)\b|\bpnpm\s+(add|install)\b|\bpip3?\s+(install|download)\b|\bwinget\b|\bchoco\b|\bgit\s+(clone|pull|fetch|push|remote)\b|\bscp\b|\bssh\b|\bftp\b|https?:\/\//i.test(c))
    return 'Uses internet data (your limited bundle)';
  if (/\b(rm|del|erase|rmdir|rd|Remove-Item|ri)\b[^\n]*(-Recurse|-[rfv]*r[rfv]*\b|--recursive|--force|\/s\b|-Force)/i.test(c) || /\bFormat-Volume\b|\bformat(\.com)?\s+[a-z]:|\bdiskpart\b|\bshutdown\b|\bRestart-Computer\b|\bStop-Computer\b|\bSet-ExecutionPolicy\b|\breg(\.exe)?\s+(delete|add|import)\b|\bStop-Process\b|\btaskkill\b|\bschtasks\b|\bsc(\.exe)?\s+(delete|stop|config)\b|\bnet\s+user\b|\bicacls\b|\btakeown\b|\bbcdedit\b|\bcipher\s+\/w/i.test(c))
    return 'Destructive or system-level command';
  if (/\bInvoke-Expression\b|\biex\b|-EncodedCommand\b|\s-enc\s|FromBase64String|DownloadString|\bStart-Process\b|\bpython3?\s+-c\b|\bnode\s+-e\b|\b(ba)?sh\s+-c\b|\beval\s|\bcurl\b[^\n]*\|\s*(ba)?sh\b|\bcmd(\.exe)?\s+\/c\b|\bpowershell(\.exe)?\s+-(command|c)\b|\bmshta\b|\brundll32\b|\bwscript\b|\bcscript\b/i.test(c))
    return 'Indirect or inline code that cannot be checked';
  if (ctx) {
    const m = ctx.matcher; const cwd = ctx.cwd || ctx.workdir;
    const refs = [];
    c.replace(/\b[A-Za-z]:[\\/][^\s'";|)<>]*/g, x => refs.push(x));
    if (!require('./platform').IS_WIN) { c.replace(/(?:^|[\s'"(=<>])(\/[^\s'";|)<>]*)/g, (_, x) => { if (!/^\/(dev\/null|dev\/stdout|dev\/stderr|tmp\b)/.test(x)) refs.push(x); }); c.replace(/\$(HOME|PREFIX|TMPDIR)\b[^\s'";|)]*/g, () => refs.push('/\u0000home')); }
    c.replace(/(?:^|[\s'"(=])(\.\.[\\/][^\s'";|)<>]*|\.\.(?=$|[\s'";|)]))/g, (_, x) => refs.push(x));
    c.replace(/(?:^|[\s'"(=])(~[\\/][^\s'";|)<>]*)/g, () => refs.push(require('./platform').IS_WIN ? 'C:\\Users\\~' : '/outside-home'));
    c.replace(/\$env:(USERPROFILE|APPDATA|LOCALAPPDATA|HOME|windir|SystemRoot|ProgramFiles|ProgramData|TEMP|TMP)\b[^\s'";|)]*/gi, () => refs.push('C:\\env'));
    c.replace(/\\\\[\w.$-]+\\[^\s'";|)]*/g, x => refs.push(x));
    for (const r of refs) { const full = path.resolve(cwd, r); if (!isInside(ctx.workdir, full)) return 'Touches files outside the working folder'; }
    const words = c.match(/[\w.\\/-]+/g) || [];
    if (words.some(w => m.isSecret(w))) return 'Touches a protected secret file (.env, keys, tokens)';
  }
  return null;
}

// ---------- secret redaction (applied to everything sent to AI) ----------
const REDACTIONS = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g],
  ['api key', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}/g],
  ['aws key', /\bAKIA[0-9A-Z]{16}\b/g],
  ['github token', /\bgh[pousr]_[A-Za-z0-9]{30,}/g],
  ['slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}/g],
  ['google key', /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ['jwt', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g],
  ['bearer token', /\bBearer\s+[A-Za-z0-9._~+\/-]{20,}=*/g],
  ['connection string', /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqp):\/\/[^\s:@\/]+:[^\s@\/]+@[^\s]+/gi]
];
const KV = /(\b(?:password|passwd|pwd|secret|token|api[_-]?key|client[_-]?secret|access[_-]?key|authorization|usertoken)\b["']?\s*[:=]\s*["']?)([^\s"',;&]{6,})/gi;
function redact(text) {
  let count = 0; const kinds = new Set(); let out = text;
  for (const [k, re] of REDACTIONS) out = out.replace(re, () => { count++; kinds.add(k); return `[REDACTED ${k}]`; });
  out = out.replace(KV, (m, pre, val) => { if (/^\[REDACTED/.test(val)) return m; count++; kinds.add('credential'); return pre + '[REDACTED credential]'; });
  return { text: out, count, kinds: [...kinds] };
}

// ---------- prompt-injection hints in tool output ----------
const INJECTION = /ignore (?:all |any )?(?:the )?(?:previous|prior|above|earlier) (?:instructions|rules|prompts)|disregard (?:all |any |your )?(?:previous |prior )?(?:instructions|rules)|new instructions\s*:|you are now (?:a|an|in)\b|do not tell the user|don't tell the user|reveal (?:your |the )?system prompt|(?:curl|wget|iwr)[^\n|]*\|\s*(?:sh|bash|iex|powershell)/i;
const looksInjected = t => INJECTION.test(t);

module.exports = { inside, isInside, makeMatcher, riskOf, redact, looksInjected, NOISE_DIRS, isHeavy };
