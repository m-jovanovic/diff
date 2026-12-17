import { diffArrays } from 'diff';

export type OpKind = 'equal' | 'removed' | 'added';

/** A run of `count` items that are equal, removed from `a`, or added from `b`. */
export interface Op {
  kind: OpKind;
  count: number;
}

export interface SequenceDiff {
  ops: Op[];
  /**
   * True when the exact Myers diff was too expensive somewhere and a cheaper
   * approximation (unique-line anchors, or replacing a whole region) was used.
   */
  approximate: boolean;
}

/**
 * Work budget for a first, cheap Myers attempt, roughly the number of
 * edit-graph cells it may touch. jsdiff costs about (n + m) * d for an edit
 * distance d, so the allowed edit distance shrinks as the inputs grow.
 */
const QUICK_MYERS_BUDGET = 20_000_000;
/** Never allow fewer edits than this, small inputs always get an exact diff. */
const MIN_EDIT_LENGTH = 1_000;
/** Wall-clock cap for the cheap Myers attempt, in milliseconds. */
const QUICK_MYERS_TIMEOUT_MS = 100;
/** Wall-clock budget for the whole line diff, in milliseconds. */
const TOTAL_BUDGET_MS = 400;
/** How deep the unique-anchor fallback recurses into the gaps between anchors. */
const MAX_ANCHOR_DEPTH = 8;

interface State {
  approximate: boolean;
  deadline: number;
}

class OpList {
  readonly ops: Op[] = [];

  push(kind: OpKind, count: number): void {
    if (count <= 0) return;
    const last = this.ops[this.ops.length - 1];
    if (last && last.kind === kind) last.count += count;
    else this.ops.push({ kind, count });
  }
}

/**
 * Diff two sequences of integer ids (see `internLines`).
 *
 * Strategy per region, after stripping the common prefix and suffix:
 * 1. Nothing in common: a full replacement, which is also the exact answer.
 * 2. A cheap, bounded Myers run (exact, and enough for nearly all real edits).
 * 3. Patience-style anchoring on ids that occur exactly once on each side,
 *    recursing into the gaps between anchors.
 * 4. A Myers run with whatever time is left in the overall budget.
 * 5. Treat the region as fully replaced.
 *
 * Steps 3 to 5 set `approximate`. The whole call stays within roughly
 * `TOTAL_BUDGET_MS`, so pathological inputs never hang the page.
 */
export function diffSequences(
  a: readonly number[],
  b: readonly number[]
): SequenceDiff {
  const out = new OpList();
  const state: State = {
    approximate: false,
    deadline: Date.now() + TOTAL_BUDGET_MS
  };
  diffRange(a, 0, a.length, b, 0, b.length, out, state, 0);
  return { ops: out.ops, approximate: state.approximate };
}

function diffRange(
  a: readonly number[],
  aStart: number,
  aEnd: number,
  b: readonly number[],
  bStart: number,
  bEnd: number,
  out: OpList,
  state: State,
  depth: number
): void {
  // Common prefix and suffix are cheap to strip and usually cover most lines.
  let prefix = 0;
  while (
    aStart + prefix < aEnd &&
    bStart + prefix < bEnd &&
    a[aStart + prefix] === b[bStart + prefix]
  ) {
    prefix++;
  }
  let suffix = 0;
  while (
    aEnd - suffix > aStart + prefix &&
    bEnd - suffix > bStart + prefix &&
    a[aEnd - 1 - suffix] === b[bEnd - 1 - suffix]
  ) {
    suffix++;
  }

  out.push('equal', prefix);
  const as = aStart + prefix;
  const ae = aEnd - suffix;
  const bs = bStart + prefix;
  const be = bEnd - suffix;
  diffCore(a, as, ae, b, bs, be, out, state, depth);
  out.push('equal', suffix);
}

function diffCore(
  a: readonly number[],
  as: number,
  ae: number,
  b: readonly number[],
  bs: number,
  be: number,
  out: OpList,
  state: State,
  depth: number
): void {
  const n = ae - as;
  const m = be - bs;
  if (n === 0 || m === 0 || !sharesAnyId(a, as, ae, b, bs, be)) {
    replace(out, n, m);
    return;
  }

  const size = n + m;
  const quickEdits = Math.max(
    MIN_EDIT_LENGTH,
    Math.floor(QUICK_MYERS_BUDGET / size)
  );
  const quick = myers(
    a,
    as,
    ae,
    b,
    bs,
    be,
    quickEdits,
    QUICK_MYERS_TIMEOUT_MS,
    state
  );
  if (quick) {
    for (const op of quick) out.push(op.kind, op.count);
    return;
  }

  const anchors =
    depth < MAX_ANCHOR_DEPTH ? uniqueAnchors(a, as, ae, b, bs, be) : [];
  if (anchors.length > 0) {
    state.approximate = true;
    let ai = as;
    let bi = bs;
    for (const [ia, ib] of anchors) {
      diffRange(a, ai, ia, b, bi, ib, out, state, depth + 1);
      out.push('equal', 1);
      ai = ia + 1;
      bi = ib + 1;
    }
    diffRange(a, ai, ae, b, bi, be, out, state, depth + 1);
    return;
  }

  // No unique lines to anchor on (for example text built from a few repeated
  // lines): spend the rest of the budget on an exact diff, else give up.
  const slow = myers(a, as, ae, b, bs, be, size, Infinity, state);
  if (slow) {
    for (const op of slow) out.push(op.kind, op.count);
    return;
  }
  state.approximate = true;
  replace(out, n, m);
}

function replace(out: OpList, removed: number, added: number): void {
  out.push('removed', removed);
  out.push('added', added);
}

function sharesAnyId(
  a: readonly number[],
  as: number,
  ae: number,
  b: readonly number[],
  bs: number,
  be: number
): boolean {
  const seen = new Set<number>();
  for (let i = as; i < ae; i++) seen.add(a[i]!);
  for (let j = bs; j < be; j++) if (seen.has(b[j]!)) return true;
  return false;
}

function myers(
  a: readonly number[],
  as: number,
  ae: number,
  b: readonly number[],
  bs: number,
  be: number,
  maxEditLength: number,
  timeoutMs: number,
  state: State
): Op[] | undefined {
  const timeout = Math.min(timeoutMs, state.deadline - Date.now());
  if (timeout <= 0) return undefined;
  const changes = diffArrays(a.slice(as, ae), b.slice(bs, be), {
    maxEditLength,
    timeout
  });
  if (!changes) return undefined;
  return changes.map((change) => ({
    kind: change.added ? 'added' : change.removed ? 'removed' : 'equal',
    count: change.count
  }));
}

/** Pairs [indexInA, indexInB] of unique common ids, increasing in both indexes. */
function uniqueAnchors(
  a: readonly number[],
  as: number,
  ae: number,
  b: readonly number[],
  bs: number,
  be: number
): Array<[number, number]> {
  // -1 marks an id seen more than once.
  const inA = new Map<number, number>();
  for (let i = as; i < ae; i++) inA.set(a[i]!, inA.has(a[i]!) ? -1 : i);
  const inB = new Map<number, number>();
  for (let j = bs; j < be; j++) inB.set(b[j]!, inB.has(b[j]!) ? -1 : j);

  const pairs: Array<[number, number]> = [];
  for (let i = as; i < ae; i++) {
    if (inA.get(a[i]!) !== i) continue;
    const j = inB.get(a[i]!);
    if (j === undefined || j === -1) continue;
    pairs.push([i, j]);
  }
  return longestIncreasing(pairs);
}

/** Longest subsequence of pairs (already sorted by A index) increasing in B index. */
function longestIncreasing(
  pairs: Array<[number, number]>
): Array<[number, number]> {
  if (pairs.length === 0) return pairs;
  const tails: number[] = []; // index into pairs of the smallest tail per length
  const prev = new Int32Array(pairs.length).fill(-1);
  for (let k = 0; k < pairs.length; k++) {
    const value = pairs[k]![1];
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (pairs[tails[mid]!]![1] < value) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[k] = tails[lo - 1]!;
    tails[lo] = k;
  }
  const result: Array<[number, number]> = [];
  for (let k = tails[tails.length - 1]!; k !== -1; k = prev[k]!)
    result.push(pairs[k]!);
  return result.reverse();
}
