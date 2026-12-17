import type {
  DiffLine,
  DiffResult,
  DiffStats,
  LineKind,
  Segment,
  SplitRow
} from '../lib/diff/types';
import { planBlocks } from './collapse';
import { el, formatCount, icons, plural, svgIcon } from './dom';

export type View = 'split' | 'unified';

/** Rows per content-visibility chunk, so the browser can skip offscreen work. */
const CHUNK_SIZE = 200;
const ROW_HEIGHT = 20;

const KIND_CLASS: Record<LineKind, string> = {
  added: 'k-add',
  removed: 'k-del',
  equal: 'k-eq'
};

const SIGN: Record<LineKind, string> = {
  added: '+',
  removed: '−',
  equal: ''
};

type RowBuilder = (index: number) => HTMLElement;

function numCell(value: number | null, kindClass: string): HTMLElement {
  return el('div', `d-num ${kindClass}`, value === null ? '' : String(value));
}

function signCell(kind: LineKind): HTMLElement {
  return el('div', `d-sign ${KIND_CLASS[kind]}`, SIGN[kind]);
}

const INDENT = /^[ \t]+/;

function segmentNode(text: string, changed: boolean): Node {
  return changed ? el('span', 'hl', text) : document.createTextNode(text);
}

/**
 * Build the text cell. Leading indentation sits in a no-wrap span so a long
 * indented line wraps inside its text instead of leaving the indent alone on
 * the first visual line.
 */
function codeCell(segments: Segment[], kindClass: string): HTMLElement {
  const cell = el('div', `d-code ${kindClass}`);
  const first = segments[0];
  if (!first) return cell;

  const lineText =
    segments.length === 1 ? first.text : segments.map((s) => s.text).join('');
  let indentLeft = INDENT.exec(lineText)?.[0].length ?? 0;
  if (segments.length === 1 && !first.changed && indentLeft === 0) {
    cell.textContent = first.text;
    return cell;
  }

  const indent = indentLeft > 0 ? el('span', 'd-indent') : null;
  if (indent) cell.append(indent);

  for (const segment of segments) {
    let { text } = segment;
    if (indent && indentLeft > 0) {
      const head = text.slice(0, indentLeft);
      const lead = INDENT.exec(head)?.[0] ?? '';
      if (lead) indent.append(segmentNode(lead, segment.changed));
      indentLeft = lead.length === head.length ? indentLeft - lead.length : 0;
      text = text.slice(lead.length);
    }
    if (text) cell.append(segmentNode(text, segment.changed));
  }
  return cell;
}

function unifiedRow(line: DiffLine): HTMLElement {
  const kindClass = KIND_CLASS[line.kind];
  const row = el('div', 'd-row');
  row.append(
    numCell(line.oldNumber, kindClass),
    numCell(line.newNumber, kindClass),
    signCell(line.kind),
    codeCell(line.segments, kindClass)
  );
  return row;
}

function appendSide(
  row: HTMLElement,
  line: DiffLine | null,
  side: 'old' | 'new'
): void {
  if (!line) {
    row.append(
      el('div', 'd-num'),
      el('div', 'd-sign'),
      el('div', 'd-code k-empty')
    );
    return;
  }
  const kindClass = KIND_CLASS[line.kind];
  row.append(
    numCell(side === 'old' ? line.oldNumber : line.newNumber, kindClass),
    signCell(line.kind),
    codeCell(line.segments, kindClass)
  );
}

function splitRow(pair: SplitRow): HTMLElement {
  const row = el('div', 'd-row');
  appendSide(row, pair.left, 'old');
  appendSide(row, pair.right, 'new');
  return row;
}

function renderRange(
  start: number,
  end: number,
  build: RowBuilder
): DocumentFragment {
  const fragment = document.createDocumentFragment();
  for (let chunkStart = start; chunkStart < end; chunkStart += CHUNK_SIZE) {
    const chunkEnd = Math.min(end, chunkStart + CHUNK_SIZE);
    const chunk = el('div', 'd-chunk');
    chunk.style.containIntrinsicSize = `auto ${(chunkEnd - chunkStart) * ROW_HEIGHT}px`;
    for (let i = chunkStart; i < chunkEnd; i++) chunk.append(build(i));
    fragment.append(chunk);
  }
  return fragment;
}

function expander(start: number, end: number, build: RowBuilder): HTMLElement {
  const button = el('button', 'd-expand');
  button.type = 'button';
  button.append(
    svgIcon(icons.unfold),
    document.createTextNode(
      `Show ${plural(end - start, 'unchanged line', 'unchanged lines')}`
    )
  );
  button.addEventListener('click', () => {
    const body = button.closest<HTMLElement>('.results-body');
    button.replaceWith(renderRange(start, end, build));
    body?.focus({ preventScroll: true });
  });
  return button;
}

function maxLineNumber(lines: DiffLine[]): number {
  let max = 1;
  for (const line of lines) {
    if (line.oldNumber !== null && line.oldNumber > max) max = line.oldNumber;
    if (line.newNumber !== null && line.newNumber > max) max = line.newNumber;
  }
  return max;
}

/** The rows of one change block: a run of changed lines with no context between. */
export type ChangeBlock = HTMLElement[];

/**
 * Render a diff into `target`, replacing what was there. Returns the change
 * blocks in order. Changed rows are never collapsed, so every block is in the
 * DOM as soon as this returns.
 */
export function renderDiff(
  target: HTMLElement,
  result: DiffResult,
  view: View
): ChangeBlock[] {
  const root = el('div', `diff diff-${view}`);
  root.style.setProperty(
    '--num-w',
    `${Math.max(2, String(maxLineNumber(result.lines)).length)}ch`
  );

  let count: number;
  let isEqual: (index: number) => boolean;
  let build: RowBuilder;

  if (view === 'unified') {
    const { lines } = result;
    count = lines.length;
    isEqual = (i) => lines[i]!.kind === 'equal';
    build = (i) => unifiedRow(lines[i]!);
  } else {
    const { rows } = result;
    count = rows.length;
    isEqual = (i) =>
      rows[i]!.left?.kind === 'equal' && rows[i]!.right?.kind === 'equal';
    build = (i) => splitRow(rows[i]!);
  }

  const changes: ChangeBlock[] = [];
  const track: RowBuilder = (i) => {
    const row = build(i);
    if (!isEqual(i)) {
      if (i === 0 || isEqual(i - 1)) changes.push([row]);
      else changes[changes.length - 1]!.push(row);
    }
    return row;
  };

  for (const block of planBlocks(count, isEqual)) {
    root.append(
      block.kind === 'show'
        ? renderRange(block.start, block.end, track)
        : expander(block.start, block.end, build)
    );
  }

  target.replaceChildren(root);
  return changes;
}

/** Friendly empty state for inputs that match. */
export function renderIdentical(target: HTMLElement, detail: string): void {
  const wrap = el('div', 'identical');
  const badge = el('div', 'identical-badge');
  badge.append(svgIcon(icons.check));
  wrap.append(
    badge,
    el('p', 'identical-title', 'No differences'),
    el('p', 'identical-text', detail)
  );
  target.replaceChildren(wrap);
}

function chip(className: string, visible: string, spoken: string): HTMLElement {
  const node = el('span', `chip ${className}`);
  node.append(el('span', '', visible), el('span', 'sr-only', ` ${spoken}`));
  return node;
}

/** Summary chips plus a five-cell add/remove ratio bar. */
export function renderStats(target: HTMLElement, stats: DiffStats): void {
  const { added, removed, unchanged } = stats;
  const fragment = document.createDocumentFragment();

  fragment.append(
    chip(
      'chip-add',
      `+${formatCount(added)}`,
      added === 1 ? 'line added' : 'lines added'
    ),
    chip(
      'chip-del',
      `−${formatCount(removed)}`,
      removed === 1 ? 'line removed' : 'lines removed'
    )
  );

  const ratio = el('span', 'ratio');
  ratio.setAttribute('aria-hidden', 'true');
  const changed = added + removed;
  const addCells = changed === 0 ? 0 : Math.round((5 * added) / changed);
  const delCells = changed === 0 ? 0 : 5 - addCells;
  for (let i = 0; i < 5; i++) {
    const state =
      i < addCells ? ' is-add' : i < addCells + delCells ? ' is-del' : '';
    ratio.append(el('span', `ratio-cell${state}`));
  }
  fragment.append(ratio);

  if (unchanged > 0) {
    fragment.append(
      el('span', 'chip chip-same', `${formatCount(unchanged)} unchanged`)
    );
  }

  target.replaceChildren(fragment);
}
