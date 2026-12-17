/** Lines of unchanged context kept around every change. */
export const CONTEXT_LINES = 3;

/** Shorter unchanged runs stay visible; hiding two lines behind a button helps nobody. */
export const MIN_HIDDEN_LINES = 4;

export interface Block {
  kind: 'show' | 'hide';
  /** Inclusive start index. */
  start: number;
  /** Exclusive end index. */
  end: number;
}

/**
 * Split `count` diff items into visible and collapsed ranges. Long unchanged
 * runs keep CONTEXT_LINES of context next to each change and hide the rest.
 */
export function planBlocks(
  count: number,
  isEqual: (index: number) => boolean,
  context = CONTEXT_LINES,
  minHidden = MIN_HIDDEN_LINES
): Block[] {
  const blocks: Block[] = [];

  const push = (kind: Block['kind'], start: number, end: number) => {
    if (end <= start) return;
    const last = blocks[blocks.length - 1];
    if (last && last.kind === kind && last.end === start) {
      last.end = end;
    } else {
      blocks.push({ kind, start, end });
    }
  };

  let i = 0;
  while (i < count) {
    let j = i;
    if (!isEqual(i)) {
      while (j < count && !isEqual(j)) j++;
      push('show', i, j);
      i = j;
      continue;
    }

    while (j < count && isEqual(j)) j++;
    const keepBefore = i === 0 ? 0 : context;
    const keepAfter = j === count ? 0 : context;
    const hidden = j - i - keepBefore - keepAfter;

    if (hidden >= minHidden) {
      push('show', i, i + keepBefore);
      push('hide', i + keepBefore, j - keepAfter);
      push('show', j - keepAfter, j);
    } else {
      push('show', i, j);
    }
    i = j;
  }

  return blocks;
}
