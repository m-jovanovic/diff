/**
 * Selecting and copying text from the diff output.
 *
 * A split row holds both sides, so a plain drag would select the left and right
 * text in turn. Pressing inside one column marks that side on the diff, and CSS
 * makes the other side unselectable, the way GitHub does it. Copying rebuilds
 * the text from the selected code cells, so blank lines survive and line
 * numbers, +/- markers and filler rows never end up in the clipboard.
 */

type Side = 'left' | 'right';

const SIDE_CLASS: Record<Side, string> = {
  left: 'select-left',
  right: 'select-right'
};

/** Cells per side in a split row: number, sign, code. */
const CELLS_PER_SIDE = 3;

function closestCell(node: Node | null): HTMLElement | null {
  const element =
    node instanceof Element ? node : (node?.parentElement ?? null);
  return element?.closest<HTMLElement>('.d-num, .d-sign, .d-code') ?? null;
}

function sideOf(cell: HTMLElement): Side {
  const row = cell.parentElement;
  const index = row ? Array.prototype.indexOf.call(row.children, cell) : 0;
  return index < CELLS_PER_SIDE ? 'left' : 'right';
}

function setSide(diff: HTMLElement, side: Side): void {
  diff.classList.toggle(SIDE_CLASS.left, side === 'left');
  diff.classList.toggle(SIDE_CLASS.right, side === 'right');
}

/**
 * Whether the selection really covers part of `cell`, not just touches its
 * edge (a drag that ends at the very start of the next line, for example).
 */
function covers(range: Range, cell: HTMLElement): boolean {
  if (!range.intersectsNode(cell)) return false;
  const edge = document.createRange();
  edge.selectNodeContents(cell);
  edge.collapse(true);
  // The selection ends where the cell starts.
  if (range.compareBoundaryPoints(Range.START_TO_END, edge) <= 0) return false;
  if (cell.textContent === '') return true;
  edge.selectNodeContents(cell);
  edge.collapse(false);
  // The selection starts where the cell ends.
  return range.compareBoundaryPoints(Range.END_TO_START, edge) < 0;
}

/** The selected part of one code cell, as plain text. */
function selectedText(cell: HTMLElement, range: Range): string {
  const part = document.createRange();
  part.selectNodeContents(cell);
  if (cell.contains(range.startContainer)) {
    part.setStart(range.startContainer, range.startOffset);
  }
  if (cell.contains(range.endContainer)) {
    part.setEnd(range.endContainer, range.endOffset);
  }
  return part.toString();
}

/** Text of the selection inside `diff`, one line per selected code cell. */
function diffSelectionText(diff: HTMLElement, range: Range): string {
  const split = diff.classList.contains('diff-split');
  const side: Side = diff.classList.contains(SIDE_CLASS.right)
    ? 'right'
    : 'left';
  const lines: string[] = [];
  for (const cell of diff.querySelectorAll<HTMLElement>('.d-code')) {
    if (!covers(range, cell)) continue;
    if (
      split &&
      (cell.classList.contains('k-empty') || sideOf(cell) !== side)
    ) {
      continue;
    }
    lines.push(selectedText(cell, range));
  }
  return lines.join('\n');
}

export function setupDiffSelection(output: HTMLElement): void {
  output.addEventListener('pointerdown', (event) => {
    const diff = output.querySelector<HTMLElement>('.diff-split');
    const cell = closestCell(event.target as Node | null);
    if (diff && cell && diff.contains(cell)) setSide(diff, sideOf(cell));
  });

  output.addEventListener('copy', (event) => {
    const diff = output.querySelector<HTMLElement>('.diff');
    const selection = document.getSelection();
    if (!diff || !selection || selection.rangeCount === 0) return;
    const range = selection.getRangeAt(0);
    if (
      range.collapsed ||
      !diff.contains(range.startContainer) ||
      !diff.contains(range.endContainer)
    ) {
      return;
    }
    if (!event.clipboardData) return;
    event.clipboardData.setData('text/plain', diffSelectionText(diff, range));
    event.preventDefault();
  });
}
