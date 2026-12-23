'use strict';
// Small line diff (LCS) for approval cards: returns a unified-style string, or a one-line summary for huge inputs.
function unifiedDiff(a, b, ctx = 2, maxLines = 160) {
  const A = a.split('\n'), B = b.split('\n');
  if (A.length * B.length > 4e6) return `(files too large to diff: ${A.length} -> ${B.length} lines)`;
  const n = A.length, m = B.length, dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ops = []; let i = 0, j = 0;
  while (i < n && j < m) { if (A[i] === B[j]) { ops.push([' ', A[i]]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) ops.push(['-', A[i++]]); else ops.push(['+', B[j++]]); }
  while (i < n) ops.push(['-', A[i++]]); while (j < m) ops.push(['+', B[j++]]);
  const keep = new Array(ops.length).fill(false);
  ops.forEach((o, k) => { if (o[0] !== ' ') for (let d = -ctx; d <= ctx; d++) if (k + d >= 0 && k + d < ops.length) keep[k + d] = true; });
  const out = []; let gap = false;
  ops.forEach((o, k) => { if (keep[k]) { out.push(o[0] + ' ' + o[1]); gap = false; } else if (!gap) { out.push('  ...'); gap = true; } });
  if (!ops.some(o => o[0] !== ' ')) return '(no changes)';
  return out.length > maxLines ? out.slice(0, maxLines).join('\n') + `\n  ... (${out.length - maxLines} more diff lines)` : out.join('\n');
}
const stats = (a, b) => { const A = a ? a.split('\n') : [], B = b.split('\n'); const sa = new Set(A), sb = new Set(B); return { added: B.filter(x => !sa.has(x)).length, removed: A.filter(x => !sb.has(x)).length }; };
module.exports = { unifiedDiff, stats };
