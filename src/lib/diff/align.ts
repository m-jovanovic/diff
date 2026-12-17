import { INLINE_SIMILARITY_THRESHOLD, tokenize } from './inline';
import type { DiffOptions } from './types';

/** Above this many removed x added cells, fall back to pairing by position. */
const MAX_ALIGN_CELLS = 10_000;

const ALL_WHITESPACE = /^\s+$/;

/**
 * Pair removed lines with added lines inside one change block, as
 * [removedIndex, addedIndex] tuples increasing in both indexes.
 *
 * Blocks with as many removed as added lines pair by position, which is what
 * edits almost always look like. Uneven blocks are aligned by similarity, so a
 * line inserted above an edited line does not push the edit out of its pair.
 * Lines that end up unpaired are still shown side by side, only without inline
 * highlights.
 */
export function alignBlock(
  removed: readonly string[],
  added: readonly string[],
  options: DiffOptions
): Array<[number, number]> {
  const r = removed.length;
  const a = added.length;
  if (r === 0 || a === 0) return [];
  if (r === a || r * a > MAX_ALIGN_CELLS) {
    return Array.from({ length: Math.min(r, a) }, (_, i) => [i, i]);
  }

  const left = removed.map((line) => profile(line, options));
  const right = added.map((line) => profile(line, options));

  // Weighted LCS: maximize the summed similarity of a monotonic pairing.
  const width = a + 1;
  const score = new Float64Array((r + 1) * width);
  const sim = new Float64Array(r * a);
  for (let i = 1; i <= r; i++) {
    for (let j = 1; j <= a; j++) {
      const s = similarity(left[i - 1]!, right[j - 1]!);
      sim[(i - 1) * a + (j - 1)] = s;
      let best = Math.max(
        score[(i - 1) * width + j]!,
        score[i * width + j - 1]!
      );
      if (s >= INLINE_SIMILARITY_THRESHOLD) {
        best = Math.max(best, score[(i - 1) * width + j - 1]! + s);
      }
      score[i * width + j] = best;
    }
  }

  const pairs: Array<[number, number]> = [];
  let i = r;
  let j = a;
  while (i > 0 && j > 0) {
    const here = score[i * width + j]!;
    const s = sim[(i - 1) * a + (j - 1)]!;
    if (
      s >= INLINE_SIMILARITY_THRESHOLD &&
      here === score[(i - 1) * width + j - 1]! + s
    ) {
      pairs.push([i - 1, j - 1]);
      i--;
      j--;
    } else if (here === score[(i - 1) * width + j]!) {
      i--;
    } else {
      j--;
    }
  }
  return pairs.reverse();
}

interface Profile {
  counts: Map<string, number>;
  size: number;
}

/** Bag of visible tokens with their character counts. */
function profile(line: string, options: DiffOptions): Profile {
  const counts = new Map<string, number>();
  let size = 0;
  for (const raw of tokenize(line)) {
    if (ALL_WHITESPACE.test(raw)) continue;
    const token = options.ignoreCase ? raw.toLowerCase() : raw;
    counts.set(token, (counts.get(token) ?? 0) + token.length);
    size += token.length;
  }
  return { counts, size };
}

/** Share of visible characters the two lines have in common, from 0 to 1. */
function similarity(x: Profile, y: Profile): number {
  if (x.size === 0 && y.size === 0) return 1;
  if (x.size === 0 || y.size === 0) return 0;
  const [small, large] = x.counts.size <= y.counts.size ? [x, y] : [y, x];
  let common = 0;
  for (const [token, count] of small.counts) {
    const other = large.counts.get(token);
    if (other) common += Math.min(count, other);
  }
  return (2 * common) / (x.size + y.size);
}
