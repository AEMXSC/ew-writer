/**
 * Word-level diff (longest common subsequence). Pure and Node-testable.
 * Whitespace runs compare as a single space, so reflowed text doesn't show as changed.
 */

// Above this many cells the table would be too big for a panel: treat it as a full rewrite.
const MAX_CELLS = 1500000;

/** Splits text into alternating word and whitespace tokens. */
export function tokenize(text) {
  return String(text ?? '').match(/\s+|\S+/g) ?? [];
}

export const normToken = (t) => (/^\s+$/.test(t) ? ' ' : t);

/** Edit script between two token lists: [{ type: 'same' | 'del' | 'ins', a?, b? }]. */
export function diffSequences(a, b) {
  const n = a.length;
  const m = b.length;
  if (n * m > MAX_CELLS) {
    return [...a.map((_, i) => ({ type: 'del', a: i })), ...b.map((_, j) => ({ type: 'ins', b: j }))];
  }
  const width = m + 1;
  const dp = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      dp[i * width + j] = a[i] === b[j]
        ? dp[(i + 1) * width + j + 1] + 1
        : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
    }
  }
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: 'same', a: i, b: j });
      i += 1;
      j += 1;
    } else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) {
      ops.push({ type: 'del', a: i });
      i += 1;
    } else {
      ops.push({ type: 'ins', b: j });
      j += 1;
    }
  }
  for (; i < n; i += 1) ops.push({ type: 'del', a: i });
  for (; j < m; j += 1) ops.push({ type: 'ins', b: j });
  return ops;
}

/**
 * Word diff for the before/after view: [{ type: 'same' | 'del' | 'ins', text }],
 * adjacent parts of the same type merged.
 */
export function wordDiff(before, after) {
  const a = tokenize(String(before ?? '').trim()).map(normToken);
  const b = tokenize(String(after ?? '').trim()).map(normToken);
  const parts = [];
  diffSequences(a, b).forEach((op) => {
    const text = op.type === 'ins' ? b[op.b] : a[op.a];
    const last = parts[parts.length - 1];
    if (last?.type === op.type) last.text += text;
    else parts.push({ type: op.type, text });
  });
  return parts;
}
