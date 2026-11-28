// Fast drop-in for makefun-diff 1.0.0.
//
// Same answer as makefun-diff on every input: the makefun-diff/1 patch of
// { old, new }. Same rule, faster engine: lines are interned to small
// integers once, then Myers's greedy search runs on typed arrays with no
// per-step allocation, and the script is rebuilt by walking the stored
// furthest-reach arrays backwards. The tie-break is the reference's own:
// on a diagonal the deletion wins when both moves reach the same point
// into the old text, and no diagonal is pruned at the edges.

const KEEP = '=';
const DELETE = '-';
const INSERT = '+';

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(parts[i] + '\n');
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

/** Intern the lines of both texts to ids; equal lines share one id. */
function intern(aLines, bLines) {
  const ids = new Map();
  const a = new Int32Array(aLines.length);
  const b = new Int32Array(bLines.length);
  let next = 0;
  for (let i = 0; i < aLines.length; i++) {
    const line = aLines[i];
    let id = ids.get(line);
    if (id === undefined) { id = next++; ids.set(line, id); }
    a[i] = id;
  }
  for (let i = 0; i < bLines.length; i++) {
    const line = bLines[i];
    let id = ids.get(line);
    if (id === undefined) { id = next++; ids.set(line, id); }
    b[i] = id;
  }
  return [a, b];
}

/**
 * Myers's greedy search over the middle slices a[loA..hiA) and b[loB..hiB),
 * returning the edit runs [{ kind, count }] in order. The forward pass
 * stores, per edit depth d, the furthest old-line count reached on each
 * diagonal; the backward pass replays the same move choice at each depth.
 */
function editRuns(a, b, loA, hiA, loB, hiB) {
  const N = hiA - loA;
  const M = hiB - loB;
  if (N === 0 && M === 0) return [];
  // vs[d] is the furthest x per diagonal k at depth d, indexed k + d, stored
  // as x + 1 so a fresh typed array already reads as "never reached" (0)
  // with no fill pass.
  const vs = [];
  let V = new Int32Array(1);
  let x = 0;
  while (x < N && x < M && a[loA + x] === b[loB + x]) x++;
  V[0] = x + 1;
  vs.push(V);
  let D = 0;
  if (x === N && x === M) return [];
  for (let d = 1; d <= N + M; d++) {
    const Vn = new Int32Array(2 * d + 1);
    const Vp = vs[d - 1];
    let done = false;
    for (let k = -d, j = 0; k <= d; k += 2, j += 2) {
      // Vn index j = k + d; the two predecessors sit at Vp[j - 2] and Vp[j].
      // Out-of-range reads on a typed array give undefined, and `| 0`
      // turns that into the same 0 an unreached diagonal holds.
      const xm1s = Vp[j - 2] | 0; // x on k - 1, + 1
      const xp1s = Vp[j] | 0; // x on k + 1, + 1
      const canDel = xm1s > 0 && xm1s <= N;
      const canIns = xp1s > 0 && xp1s - k <= M + 1;
      if (!canDel && !canIns) continue;
      let nx;
      if (canDel && (!canIns || xm1s >= xp1s - 1)) nx = xm1s; // deletion wins ties
      else nx = xp1s - 1; // insertion
      const lim = N < M + k ? N : M + k; // the snake's far end on this diagonal
      while (nx < lim && a[loA + nx] === b[loB + nx - k]) nx++;
      Vn[j] = nx + 1;
      if (nx === N && nx - k === M) { D = d; done = true; break; }
    }
    vs.push(Vn);
    if (done) break;
  }
  // Walk the stored depths backwards, rebuilding the runs in reverse.
  const rev = [];
  x = N;
  let y = M;
  for (let d = D; d >= 1; d--) {
    const k = x - y;
    const Vp = vs[d - 1];
    const j = k + d; // this diagonal's index in a depth-d array
    const xm1s = j - 2 >= 0 ? Vp[j - 2] : 0;
    const xp1s = j <= 2 * d - 2 ? Vp[j] : 0;
    const canDel = xm1s > 0 && xm1s <= N;
    const canIns = xp1s > 0 && xp1s - k <= M + 1;
    const del = canDel && (!canIns || xm1s >= xp1s - 1);
    const xMove = del ? xm1s : xp1s - 1;
    const snake = x - xMove;
    if (snake > 0) rev.push({ kind: KEEP, count: snake });
    rev.push({ kind: del ? DELETE : INSERT, count: 1 });
    if (del) { x = xm1s - 1; y = x - (k - 1); }
    else { x = xp1s - 1; y = x - (k + 1); }
  }
  if (x > 0) rev.push({ kind: KEEP, count: x });
  // Reverse, merging runs of the same kind.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === r.kind) last.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? op + line : op + line + '\n%\n';
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const aLines = tokenize(input.old);
  const bLines = tokenize(input.new);
  const n = aLines.length;
  const m = bLines.length;
  const [a, b] = intern(aLines, bLines);
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a[n - 1 - suffix] === b[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(a, b, prefix, n - suffix, prefix, m - suffix));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * 3 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * 3) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, aLines[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, aLines[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, bLines[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, aLines[at]));
  }
  return out.join('');
}
