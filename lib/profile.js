'use strict';
// Limits by model size. ctx = context window in tokens; chars = history the app will send; out/read = tool result limits.
const LOCAL = /\/\/(localhost|127\.0\.0\.1|\[::1\]|[^\/]*\.(trycloudflare\.com|ngrok-free\.app|ngrok\.io|loca\.lt))(?=[:\/]|$)/i;
const SIZES = {
  small: { ctx: 8192, out: 3000, read: 150 },
  medium: { ctx: 8192, out: 6000, read: 250 },
  large: { ctx: 8192, out: 16000, read: 600 }
};

function profile({ kind, model, baseUrl, size, ctx } = {}) {
  if (kind !== 'openai') return { size: 'chat', local: false, out: 12000, read: 400, chars: 0 };
  const local = LOCAL.test(baseUrl || ''), m = /(\d+(?:\.\d+)?)b\b/i.exec(model || '');
  const auto = m ? (+m[1] <= 8 ? 'small' : +m[1] <= 24 ? 'medium' : 'large') : local ? 'medium' : 'large';
  const name = SIZES[size] ? size : auto;
  const tokens = +ctx >= 2048 ? +ctx : local ? SIZES[name].ctx : 64000;
  const chars = Math.floor((tokens - Math.min(2048, tokens / 4)) * 3);
  return { size: name, local, out: Math.min(SIZES[name].out, Math.max(2000, Math.floor(chars / 3))), read: SIZES[name].read, chars };
}

// Returns a copy of messages within max characters: old turns are shortened first, then dropped in pairs.
// The system prompt, the first task and the last two messages are always kept.
function fit(messages, max) {
  const total = a => a.reduce((n, x) => n + x.content.length, 0);
  if (!max || total(messages) <= max) return messages;
  const out = messages.map((x, i) => i < 2 || i >= messages.length - 2 || x.content.length <= 700 ? x
    : { role: x.role, content: x.content.slice(0, 600) + '\n...[shortened: read the file again if needed]' });
  while (out.length > 5 && total(out) > max) out.splice(2, 2);
  return out;
}
module.exports = { profile, fit };
