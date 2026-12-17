import { alignBlock } from './align';
import { inlineHighlights, plainSegments } from './inline';
import { diffSequences } from './sequence';
import { internLines, lineKeyFn, splitLines } from './text';
import {
  defaultOptions,
  type DiffLine,
  type DiffOptions,
  type DiffResult,
  type SplitRow
} from './types';

export * from './types';
export { INLINE_SIMILARITY_THRESHOLD, MAX_INLINE_LINE_LENGTH } from './inline';
export { normalizeNewlines, splitLines } from './text';

/**
 * Total time inline highlighting may take for one diff, in milliseconds.
 * Paired lines past the deadline are shown without inline highlights.
 */
const INLINE_BUDGET_MS = 150;

function resolveOptions(options: Partial<DiffOptions>): DiffOptions {
  return {
    ignoreWhitespace:
      typeof options.ignoreWhitespace === 'boolean'
        ? options.ignoreWhitespace
        : defaultOptions.ignoreWhitespace,
    ignoreCase:
      typeof options.ignoreCase === 'boolean'
        ? options.ignoreCase
        : defaultOptions.ignoreCase
  };
}

const now: () => number =
  typeof performance !== 'undefined'
    ? () => performance.now()
    : () => Date.now();

/**
 * Compute a line diff between two texts.
 *
 * - Line breaks are normalized (CRLF and CR become LF) before comparing.
 * - A trailing newline ends the last line, it does not add an empty one, so a
 *   missing newline at the end of either text never shows up as a change.
 * - With `ignoreWhitespace` or `ignoreCase`, lines equal under those rules are
 *   unchanged. Unified output shows them with the right (changed) text; split
 *   rows show each side's own text.
 * - Within a change block every removed line comes before every added line.
 *   Removed and added lines pair up for the split view (by position when the
 *   counts match, by similarity otherwise, see `alignBlock`), and each pair
 *   gets word-level inline highlights unless the lines are too different
 *   (see `INLINE_SIMILARITY_THRESHOLD`) or too long.
 */
export function computeDiff(
  left: string,
  right: string,
  options: Partial<DiffOptions> = {}
): DiffResult {
  const opts = resolveOptions(options);
  const oldLines = splitLines(left);
  const newLines = splitLines(right);
  const { oldIds, newIds } = internLines(oldLines, newLines, lineKeyFn(opts));
  const { ops, approximate } = diffSequences(oldIds, newIds);

  const lines: DiffLine[] = [];
  const rows: SplitRow[] = [];
  const stats = { added: 0, removed: 0, unchanged: 0 };
  const deadline = now() + INLINE_BUDGET_MS;
  let oi = 0;
  let ni = 0;

  let k = 0;
  while (k < ops.length) {
    const op = ops[k]!;
    if (op.kind === 'equal') {
      for (let c = 0; c < op.count; c++, oi++, ni++) {
        const oldText = oldLines[oi]!;
        const newText = newLines[ni]!;
        const line: DiffLine = {
          kind: 'equal',
          oldNumber: oi + 1,
          newNumber: ni + 1,
          segments: plainSegments(newText)
        };
        lines.push(line);
        rows.push({
          left:
            oldText === newText
              ? line
              : { ...line, segments: plainSegments(oldText) },
          right: line
        });
      }
      stats.unchanged += op.count;
      k++;
      continue;
    }

    // A change block: every non-equal op up to the next equal run.
    let removedCount = 0;
    let addedCount = 0;
    while (k < ops.length && ops[k]!.kind !== 'equal') {
      if (ops[k]!.kind === 'removed') removedCount += ops[k]!.count;
      else addedCount += ops[k]!.count;
      k++;
    }

    const removed: DiffLine[] = [];
    for (let c = 0; c < removedCount; c++, oi++) {
      removed.push({
        kind: 'removed',
        oldNumber: oi + 1,
        newNumber: null,
        segments: plainSegments(oldLines[oi]!)
      });
    }
    const added: DiffLine[] = [];
    for (let c = 0; c < addedCount; c++, ni++) {
      added.push({
        kind: 'added',
        oldNumber: null,
        newNumber: ni + 1,
        segments: plainSegments(newLines[ni]!)
      });
    }

    // Past the time budget, skip both alignment and highlighting.
    const inTime = now() < deadline;
    const pairs = inTime
      ? alignBlock(
          removed.map((line) => line.segments[0]!.text),
          added.map((line) => line.segments[0]!.text),
          opts,
          deadline
        )
      : [];
    for (const [p, q] of pairs) {
      if (now() >= deadline) break;
      const oldLine = removed[p]!;
      const newLine = added[q]!;
      const highlights = inlineHighlights(
        oldLine.segments[0]!.text,
        newLine.segments[0]!.text,
        opts
      );
      if (highlights) {
        oldLine.segments = highlights.left;
        newLine.segments = highlights.right;
      }
    }

    for (const line of removed) lines.push(line);
    for (const line of added) lines.push(line);
    pushRows(rows, removed, added, inTime ? pairs : positional(removed, added));
    stats.removed += removedCount;
    stats.added += addedCount;
  }

  const result: DiffResult = {
    lines,
    rows,
    stats,
    identical: stats.added === 0 && stats.removed === 0
  };
  if (approximate) result.approximate = true;
  return result;
}

function positional(
  removed: readonly DiffLine[],
  added: readonly DiffLine[]
): Array<[number, number]> {
  const count = Math.min(removed.length, added.length);
  return Array.from({ length: count }, (_, i) => [i, i]);
}

/**
 * Lay a change block out as split rows. Paired lines share a row. Unpaired
 * lines between two pairs sit side by side as well, so the block stays as
 * compact as it would be with plain positional pairing.
 */
function pushRows(
  rows: SplitRow[],
  removed: readonly DiffLine[],
  added: readonly DiffLine[],
  pairs: ReadonlyArray<[number, number]>
): void {
  let i = 0;
  let j = 0;
  const fill = (iEnd: number, jEnd: number) => {
    while (i < iEnd || j < jEnd) {
      rows.push({
        left: i < iEnd ? removed[i++]! : null,
        right: j < jEnd ? added[j++]! : null
      });
    }
  };
  for (const [p, q] of pairs) {
    fill(p, q);
    rows.push({ left: removed[i++]!, right: added[j++]! });
  }
  fill(removed.length, added.length);
}
