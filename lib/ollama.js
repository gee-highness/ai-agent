'use strict';
// Reads a model's context sizes from an Ollama server (local, or your own HTTPS tunnel).
async function contextInfo(baseUrl, model) {
  const b = new URL(baseUrl);
  const local = /^(127\.0\.0\.1|localhost|\[::1\])$/.test(b.hostname);
  const tunnel = b.protocol === 'https:' && /(\.trycloudflare\.com|\.ngrok-free\.app|\.ngrok\.io|\.loca\.lt)$/i.test(b.hostname);
  if (!local && !tunnel) throw new Error('Only a local server or your own HTTPS tunnel can be checked.');
  if (!model) throw new Error('Choose a model first.');
  const call = async (p, body) => {
    const r = await fetch(b.origin + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error('Ollama returned ' + r.status);
    return r.json();
  };
  const show = await call('/api/show', { model });
  const key = Object.keys(show.model_info || {}).find(k => k.endsWith('.context_length'));
  const set = /^\s*num_ctx\s+(\d+)/m.exec(show.parameters || '');
  let loaded = null;
  try {
    const running = (await call('/api/ps')).models || [];
    const hit = running.find(x => x.name === model || x.name === model + ':latest');
    loaded = (hit && hit.context_length) || null;
  } catch {}
  return { max: key ? show.model_info[key] : null, set: set ? +set[1] : null, loaded };
}
module.exports = { contextInfo };
