import { formatPatch, FILE_HEADERS_ONLY, type StructuredPatchHunk } from 'diff';
import { normalizeNewlines, splitLines } from './diff/text';
import type { DiffLine, DiffResult } from './diff/types';

/** Lines of unchanged context around each hunk, like `diff -u`. */
export const PATCH_CONTEXT = 3;

const NO_NEWLINE = '\\ No newline at end of file';

export interface PatchNames {
  oldName?: string;
  newName?: string;
}

/**
 * Write a diff result as a standard unified patch.
 *
 * The hunks come from the same result the page shows, so the ignore
 * whitespace and ignore case options apply to the patch too: lines equal under
 * those rules are context, not changes. Context lines carry the original
 * text, so the patch applies to the left side. jsdiff formats the output.
 *
 * Like the rendered diff, a missing newline at the end of a file is not a
 * change of its own. It is marked on a changed or context last line, as
 * `diff -u` does, whenever that line is part of a hunk.
 */
export function createUnifiedPatch(
  left: string,
  right: string,
  result: DiffResult,
  { oldName = 'original', newName = 'changed' }: PatchNames = {}
): string {
  const oldLines = splitLines(left);
  const newLines = splitLines(right);
  const oldMissingNewline = missingFinalNewline(left);
  const newMissingNewline = missingFinalNewline(right);
  const { lines } = result;

  const hunks: StructuredPatchHunk[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i]!.kind === 'equal') {
      i++;
      continue;
    }

    // Grow the hunk while the next change is close enough to share context.
    let end = i;
    let j = i;
    while (j < lines.length) {
      if (lines[j]!.kind !== 'equal') {
        end = ++j;
        continue;
      }
      let k = j;
      while (k < lines.length && lines[k]!.kind === 'equal') k++;
      if (k === lines.length || k - j > 2 * PATCH_CONTEXT) break;
      j = k;
    }

    const start = Math.max(0, i - PATCH_CONTEXT);
    const stop = Math.min(lines.length, end + PATCH_CONTEXT);
    hunks.push(buildHunk(lines, start, stop));
    i = stop;
  }

  function buildHunk(
    all: readonly DiffLine[],
    start: number,
    stop: number
  ): StructuredPatchHunk {
    const hunk: StructuredPatchHunk = {
      oldStart: startNumber(all, start, stop, 'oldNumber'),
      oldLines: 0,
      newStart: startNumber(all, start, stop, 'newNumber'),
      newLines: 0,
      lines: []
    };
    for (let n = start; n < stop; n++) {
      const line = all[n]!;
      const { oldNumber, newNumber } = line;
      const oldLast = oldNumber === oldLines.length && oldMissingNewline;
      const newLast = newNumber === newLines.length && newMissingNewline;
      if (line.kind === 'equal') {
        hunk.lines.push(' ' + oldLines[oldNumber! - 1]!);
        if (oldLast && newLast) hunk.lines.push(NO_NEWLINE);
        hunk.oldLines++;
        hunk.newLines++;
      } else if (line.kind === 'removed') {
        hunk.lines.push('-' + oldLines[oldNumber! - 1]!);
        if (oldLast) hunk.lines.push(NO_NEWLINE);
        hunk.oldLines++;
      } else {
        hunk.lines.push('+' + newLines[newNumber! - 1]!);
        if (newLast) hunk.lines.push(NO_NEWLINE);
        hunk.newLines++;
      }
    }
    return hunk;
  }

  return formatPatch(
    {
      oldFileName: oldName,
      newFileName: newName,
      oldHeader: undefined,
      newHeader: undefined,
      hunks
    },
    FILE_HEADERS_ONLY
  );
}

/**
 * The 1-based line a hunk starts at on one side. When the hunk has no lines
 * on that side, this is the line after the insertion point, which formatPatch
 * turns into the `-N,0` form.
 */
function startNumber(
  lines: readonly DiffLine[],
  start: number,
  stop: number,
  key: 'oldNumber' | 'newNumber'
): number {
  for (let n = start; n < stop; n++) {
    const value = lines[n]![key];
    if (value !== null) return value;
  }
  for (let n = start - 1; n >= 0; n--) {
    const value = lines[n]![key];
    if (value !== null) return value + 1;
  }
  return 1;
}

function missingFinalNewline(value: string): boolean {
  return value !== '' && !normalizeNewlines(value).endsWith('\n');
}
