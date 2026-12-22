export interface DiffToken {
  type: 'equal' | 'add' | 'remove';
  value: string;
}

/** Fast word-level LCS diff suitable for academic paragraphs */
export function computeWordDiff(original: string, rewritten: string): DiffToken[] {
  const a = original.split(/(\s+)/).filter((t) => t.length > 0);
  const b = rewritten.split(/(\s+)/).filter((t) => t.length > 0);

  // For very long paragraphs, fall back to prefix/middle/suffix diff to stay instantaneous
  if (a.length * b.length > 180_000) {
    let prefix = 0;
    while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
      prefix += 1;
    }
    let suffix = 0;
    while (
      suffix < a.length - prefix &&
      suffix < b.length - prefix &&
      a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
    ) {
      suffix += 1;
    }
    const tokens: DiffToken[] = [];
    if (prefix > 0) tokens.push({ type: 'equal', value: a.slice(0, prefix).join('') });
    if (prefix < a.length - suffix) {
      tokens.push({ type: 'remove', value: a.slice(prefix, a.length - suffix).join('') });
    }
    if (prefix < b.length - suffix) {
      tokens.push({ type: 'add', value: b.slice(prefix, b.length - suffix).join('') });
    }
    if (suffix > 0) tokens.push({ type: 'equal', value: a.slice(a.length - suffix).join('') });
    return tokens;
  }

  const m = a.length;
  const n = b.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const raw: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      raw.push({ type: 'equal', value: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({ type: 'remove', value: a[i] });
      i += 1;
    } else {
      raw.push({ type: 'add', value: b[j] });
      j += 1;
    }
  }
  while (i < m) raw.push({ type: 'remove', value: a[i++] });
  while (j < n) raw.push({ type: 'add', value: b[j++] });

  // Coalesce adjacent tokens of the same type
  const merged: DiffToken[] = [];
  for (const tok of raw) {
    const prev = merged[merged.length - 1];
    if (prev && prev.type === tok.type) {
      prev.value += tok.value;
    } else {
      merged.push({ ...tok });
    }
  }
  return merged;
}
