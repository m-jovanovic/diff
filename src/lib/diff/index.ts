import { diffLines } from 'diff';
import {
  defaultOptions,
  type DiffLine,
  type DiffOptions,
  type DiffResult,
  type SplitRow
} from './types';

export * from './types';

function splitLines(value: string): string[] {
  const lines = value.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/**
 * Compute a line diff between two texts.
 * Stub implementation: line-level only, no inline highlights, naive pairing.
 */
export function computeDiff(
  left: string,
  right: string,
  options: Partial<DiffOptions> = {}
): DiffResult {
  const opts = { ...defaultOptions, ...options };
  const changes = diffLines(left, right, {
    ignoreWhitespace: opts.ignoreWhitespace,
    ignoreCase: opts.ignoreCase
  });

  const lines: DiffLine[] = [];
  const rows: SplitRow[] = [];
  let oldNumber = 1;
  let newNumber = 1;
  let pendingRemoved: DiffLine[] = [];

  const flush = (added: DiffLine[] = []) => {
    const count = Math.max(pendingRemoved.length, added.length);
    for (let i = 0; i < count; i++) {
      rows.push({ left: pendingRemoved[i] ?? null, right: added[i] ?? null });
    }
    pendingRemoved = [];
  };

  for (const change of changes) {
    const kind = change.added ? 'added' : change.removed ? 'removed' : 'equal';
    const batch: DiffLine[] = splitLines(change.value).map((text) => ({
      kind,
      oldNumber: kind === 'added' ? null : oldNumber++,
      newNumber: kind === 'removed' ? null : newNumber++,
      segments: [{ text, changed: false }]
    }));
    lines.push(...batch);
    if (kind === 'removed') {
      pendingRemoved.push(...batch);
    } else if (kind === 'added') {
      flush(batch);
    } else {
      flush();
      for (const line of batch) rows.push({ left: line, right: line });
    }
  }
  flush();

  const stats = {
    added: lines.filter((l) => l.kind === 'added').length,
    removed: lines.filter((l) => l.kind === 'removed').length,
    unchanged: lines.filter((l) => l.kind === 'equal').length
  };

  return {
    lines,
    rows,
    stats,
    identical: stats.added === 0 && stats.removed === 0
  };
}
