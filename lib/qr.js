'use strict';
// Offline QR code as an SVG string (uses the vendored MIT "qrcode" core; no network).
const QR = require('../vendor/qrcode/core/qrcode');
function svg(text) {
  const q = QR.create(String(text), { errorCorrectionLevel: 'M' }), n = q.modules.size, d = q.modules.data, m = 3;
  let p = ''; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (d[y * n + x]) p += `M${x + m} ${y + m}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${p}" fill="#000"/></svg>`;
}
module.exports = { svg };
