import { computeDiff, defaultOptions, normalizeNewlines } from '../lib/diff';
import type { DiffOptions, DiffResult } from '../lib/diff/types';
import { createUnifiedPatch } from '../lib/patch';
import { ShareTooLargeError, type SharedState } from '../lib/share';
import { setupDiffSelection } from './copy-select';
import { byId, formatCount, plural, prefersReducedMotion } from './dom';
import { exampleLeft, exampleName, exampleRight } from './example';
import { preventStrayDrops, setupFileLoading, type Side } from './files';
import { createChangeNav } from './navigate';
import { renderDiff, renderIdentical, renderStats, type View } from './render';
import {
  LONG_LINK_CHARS,
  clearShareHash,
  copyText,
  readSharedState,
  writeShareUrl
} from './share-ui';
import { loadState, saveState } from './storage';
import { showToast } from './toast';

/* Elements */

const inputs: Record<Side, HTMLTextAreaElement> = {
  left: byId('left-input'),
  right: byId('right-input')
};
const metas: Record<Side, HTMLElement> = {
  left: byId('left-meta'),
  right: byId('right-meta')
};
const fileLabels: Record<Side, HTMLElement> = {
  left: byId('left-file-name'),
  right: byId('right-file-name')
};

const compareButton = byId<HTMLButtonElement>('compare-btn');
const optionInputs: Record<keyof DiffOptions, HTMLInputElement> = {
  ignoreWhitespace: byId('opt-whitespace'),
  ignoreCase: byId('opt-case')
};
const placeholder = byId('results-placeholder');
const results = byId('results');
const statsTarget = byId('results-stats');
const output = byId('diff-output');
const viewButtons: Record<View, HTMLButtonElement> = {
  split: byId('view-split'),
  unified: byId('view-unified')
};
const staleNote = byId('stale-note');
const srStatus = byId('sr-status');
const changeNav = createChangeNav(
  {
    group: byId('change-nav'),
    prev: byId('prev-change'),
    next: byId('next-change'),
    count: byId('change-count'),
    header: byId('results-head')
  },
  (message) => {
    srStatus.textContent = message;
  }
);

/* State */

/** Above this many characters (both sides together), edits wait for Compare. */
const LIVE_LIMIT = 200_000;
/** Pause after the last keystroke before the diff updates. */
const LIVE_DELAY_MS = 300;

const state = {
  options: { ...defaultOptions } as DiffOptions,
  view: 'split' as View,
  result: null as DiffResult | null,
  /** The exact texts behind the current result, to detect stale output. */
  compared: { left: '', right: '' }
};

/* Helpers */

function describeSize(value: string): string {
  if (!value) return 'Empty';
  let lines = 1;
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) === 10) lines++;
  }
  if (value.endsWith('\n')) lines--;
  return `${plural(lines, 'line', 'lines')} · ${plural(value.length, 'char', 'chars')}`;
}

function updateMeta(side: Side): void {
  metas[side].textContent = describeSize(inputs[side].value);
}

function setFileLabel(side: Side, name: string | null): void {
  fileLabels[side].textContent = name ?? '';
  fileLabels[side].title = name ?? '';
  fileLabels[side].hidden = !name;
}

function setSide(side: Side, value: string, fileName: string | null = null) {
  inputs[side].value = value;
  setFileLabel(side, fileName);
  updateMeta(side);
}

function nextPaint(): Promise<void> {
  return new Promise((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  );
}

/** Results that start this close to the bottom edge count as below the fold. */
const FOLD_MARGIN_PX = 96;

/**
 * Bring the result into view only when it starts below the fold, so the page
 * never jumps away from the editors while the result is already on screen.
 */
function scrollToResults(): void {
  const top = results.getBoundingClientRect().top;
  if (top < window.innerHeight - FOLD_MARGIN_PX) return;
  results.scrollIntoView({
    behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    block: 'start'
  });
}

/* Persistence */

let saveTimer: number | undefined;

function saveNow(): void {
  window.clearTimeout(saveTimer);
  saveState({
    left: inputs.left.value,
    right: inputs.right.value,
    options: { ...state.options },
    view: state.view,
    compared: state.result !== null
  });
}

function scheduleSave(): void {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveNow, 400);
}

/* Results */

/** Drop one final line break of any style. */
const dropFinalBreak = (value: string) => value.replace(/(?:\r\n|\r|\n)$/, '');

/**
 * Name what sets two texts apart when the diff ignores it on purpose: line
 * endings and a final newline. Returns null when the content itself differs.
 */
function layoutOnlyDifference(left: string, right: string): string | null {
  const a = normalizeNewlines(left);
  const b = normalizeNewlines(right);
  if (a === b) return 'line endings';
  if (dropFinalBreak(a) !== dropFinalBreak(b)) return null;
  return dropFinalBreak(left) === dropFinalBreak(right)
    ? 'a trailing newline'
    : 'line endings and a trailing newline';
}

function identicalDetail(): string {
  const { left, right } = state.compared;
  if (left === right) {
    return 'Both sides contain exactly the same text.';
  }
  const layout = layoutOnlyDifference(left, right);
  if (layout) {
    return `No differences in content. The texts differ only in ${layout}.`;
  }
  const ignored = [
    state.options.ignoreWhitespace ? 'whitespace' : '',
    state.options.ignoreCase ? 'letter case' : ''
  ].filter(Boolean);
  return ignored.length
    ? `The texts match when you ignore ${ignored.join(' and ')}.`
    : 'The two texts are identical.';
}

function renderResult(): void {
  const { result } = state;
  if (!result) return;
  renderStats(statsTarget, result.stats);
  results.classList.toggle('is-identical', result.identical);
  if (result.identical) {
    renderIdentical(output, identicalDetail());
    changeNav.set([]);
  } else {
    changeNav.set(renderDiff(output, result, state.view));
  }
}

function announce(result: DiffResult): void {
  srStatus.textContent = result.identical
    ? 'No differences found.'
    : `${plural(result.stats.added, 'line', 'lines')} added, ${plural(result.stats.removed, 'line', 'lines')} removed.`;
}

function isLive(): boolean {
  return inputs.left.value.length + inputs.right.value.length <= LIVE_LIMIT;
}

/** Large texts skip live updates, so say when the result is out of date. */
function updateStale(): void {
  const stale =
    state.result !== null &&
    !isLive() &&
    (inputs.left.value !== state.compared.left ||
      inputs.right.value !== state.compared.right);
  staleNote.hidden = !stale;
}

let liveTimer: number | undefined;

/** After the first comparison, keep the result in step with the text. */
function scheduleLiveCompare(): void {
  window.clearTimeout(liveTimer);
  if (!state.result || !isLive()) return;
  liveTimer = window.setTimeout(runLiveCompare, LIVE_DELAY_MS);
}

function runLiveCompare(): void {
  if (!state.result) return;
  if (comparing) {
    scheduleLiveCompare();
    return;
  }
  if (!inputs.left.value && !inputs.right.value) {
    resetResults();
    return;
  }
  void compare({ live: true });
}

function resetResults(): void {
  state.result = null;
  results.hidden = true;
  placeholder.hidden = false;
  output.replaceChildren();
  statsTarget.replaceChildren();
  changeNav.set([]);
}

let comparing = false;

interface CompareOptions {
  /** Bring the result into view afterwards, when it starts below the fold. */
  scroll?: boolean;
  /** A quiet update while typing: no spinner, no announcement, no scrolling. */
  live?: boolean;
}

async function compare({
  scroll = false,
  live = false
}: CompareOptions = {}): Promise<void> {
  if (comparing) return;
  window.clearTimeout(liveTimer);
  const left = inputs.left.value;
  const right = inputs.right.value;
  if (!left && !right) {
    showToast('Add some text to compare first.', { tone: 'warning' });
    inputs.left.focus();
    return;
  }

  comparing = true;
  const heavy = !live && left.length + right.length > 150_000;
  if (heavy) {
    compareButton.classList.add('is-busy');
    compareButton.setAttribute('aria-busy', 'true');
    await nextPaint();
  }

  try {
    const scrollY = window.scrollY;
    state.result = computeDiff(left, right, state.options);
    state.compared = { left, right };
    placeholder.hidden = true;
    results.hidden = false;
    staleNote.hidden = true;
    renderResult();
    if (live) {
      // Re-rendering below the editors must not move the page under the caret.
      if (window.scrollY !== scrollY) window.scrollTo(0, scrollY);
    } else {
      announce(state.result);
    }
    scheduleSave();
    if (scroll) scrollToResults();
  } catch (error) {
    console.error(error);
    showToast('Something went wrong while comparing these texts.', {
      tone: 'warning'
    });
  } finally {
    comparing = false;
    compareButton.classList.remove('is-busy');
    compareButton.removeAttribute('aria-busy');
  }
}

/* Options and view */

function applyOptions(options: Partial<DiffOptions> | undefined): void {
  state.options = {
    ignoreWhitespace: options?.ignoreWhitespace === true,
    ignoreCase: options?.ignoreCase === true
  };
  optionInputs.ignoreWhitespace.checked = state.options.ignoreWhitespace;
  optionInputs.ignoreCase.checked = state.options.ignoreCase;
}

/** Phone-sized screens, where split columns get too narrow to read. */
function isNarrow(): boolean {
  return window.matchMedia('(max-width: 767px)').matches;
}

function setView(view: View): void {
  state.view = view;
  for (const [name, button] of Object.entries(viewButtons)) {
    button.setAttribute('aria-pressed', String(name === view));
  }
}

/* Actions */

function afterTextChange(): void {
  clearShareHash();
  updateStale();
  scheduleSave();
  scheduleLiveCompare();
}

function swapSides(): void {
  const left = inputs.left.value;
  const leftFile = fileLabels.left.hidden ? null : fileLabels.left.textContent;
  const rightFile = fileLabels.right.hidden
    ? null
    : fileLabels.right.textContent;
  setSide('left', inputs.right.value, rightFile);
  setSide('right', left, leftFile);
  afterTextChange();
  if (state.result) void compare();
}

function clearSides(): void {
  const before = {
    left: inputs.left.value,
    right: inputs.right.value,
    leftFile: fileLabels.left.hidden ? null : fileLabels.left.textContent,
    rightFile: fileLabels.right.hidden ? null : fileLabels.right.textContent,
    hadResult: state.result !== null
  };
  if (!before.left && !before.right && !before.hadResult) return;

  setSide('left', '');
  setSide('right', '');
  resetResults();
  afterTextChange();
  inputs.left.focus();

  showToast('Cleared both sides', {
    action: {
      label: 'Undo',
      run: () => {
        setSide('left', before.left, before.leftFile);
        setSide('right', before.right, before.rightFile);
        afterTextChange();
        if (before.hadResult) void compare();
      }
    }
  });
}

function loadExample(): void {
  setSide('left', exampleLeft, exampleName);
  setSide('right', exampleRight, exampleName);
  afterTextChange();
  void compare({ scroll: true });
}

/** Links past the decode limit would never open, so point to the patch. */
function showTooLargeToShare(): void {
  // Offer the patch only when it matches the text in the editors.
  const hasPatch =
    state.result !== null &&
    !state.result.identical &&
    state.compared.left === inputs.left.value &&
    state.compared.right === inputs.right.value;
  showToast(
    hasPatch
      ? 'These texts are too large to share as a link. Copy the patch instead.'
      : 'These texts are too large to share as a link. Compare them and use Copy patch instead.',
    hasPatch
      ? {
          tone: 'warning',
          action: { label: 'Copy patch', run: () => void copyPatch() }
        }
      : { tone: 'warning', duration: 6000 }
  );
}

async function copyLink(): Promise<void> {
  const shared: SharedState = {
    left: inputs.left.value,
    right: inputs.right.value,
    options: { ...state.options },
    view: state.view
  };
  let url: string;
  try {
    url = await writeShareUrl(shared);
  } catch (error) {
    if (error instanceof ShareTooLargeError) {
      showTooLargeToShare();
      return;
    }
    console.error(error);
    showToast('Could not create a link for this text.', { tone: 'warning' });
    return;
  }
  const copied = await copyText(url);
  if (!copied) {
    showToast('Copy failed. The link is in the address bar.', {
      tone: 'warning'
    });
  } else if (url.length > LONG_LINK_CHARS) {
    showToast(
      `Link copied. At ${formatCount(url.length)} characters, some apps may truncate it.`,
      { tone: 'warning', duration: 6000 }
    );
  } else {
    showToast('Link copied');
  }
}

/** The current result as a unified patch, or null when there is nothing to write. */
function currentPatch(): string | null {
  const { result } = state;
  if (!result || result.identical) return null;
  return createUnifiedPatch(state.compared.left, state.compared.right, result);
}

async function copyPatch(): Promise<void> {
  const patch = currentPatch();
  if (!patch) return;
  if (await copyText(patch)) {
    showToast('Patch copied');
  } else {
    showToast('Copy failed. Try downloading the patch instead.', {
      tone: 'warning'
    });
  }
}

function downloadPatch(): void {
  const patch = currentPatch();
  if (!patch) return;
  const url = URL.createObjectURL(
    new Blob([patch], { type: 'text/x-diff;charset=utf-8' })
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'changes.diff';
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Downloaded changes.diff');
}

/** The work a share link replaces, kept so the visitor can get it back. */
interface Draft {
  left: string;
  right: string;
  leftFile: string | null;
  rightFile: string | null;
  options: DiffOptions;
  view: View | null;
  compared: boolean;
}

function currentDraft(): Draft {
  return {
    left: inputs.left.value,
    right: inputs.right.value,
    leftFile: fileLabels.left.hidden ? null : fileLabels.left.textContent,
    rightFile: fileLabels.right.hidden ? null : fileLabels.right.textContent,
    options: { ...state.options },
    view: state.view,
    compared: state.result !== null
  };
}

function savedDraft(): Draft | null {
  const saved = loadState();
  if (!saved) return null;
  return {
    left: saved.left ?? '',
    right: saved.right ?? '',
    leftFile: null,
    rightFile: null,
    options: { ...defaultOptions, ...saved.options },
    view: saved.view ?? null,
    compared: saved.compared === true
  };
}

function restoreDraft(draft: Draft): void {
  applyOptions(draft.options);
  if (draft.view) setView(draft.view);
  setSide('left', draft.left, draft.leftFile);
  setSide('right', draft.right, draft.rightFile);
  afterTextChange();
  if (draft.compared) void compare();
  else resetResults();
}

/**
 * Open a shared comparison. When it replaces different text the visitor was
 * working on, offer that text back.
 */
async function openShared(
  shared: SharedState,
  previous: Draft | null
): Promise<void> {
  await loadShared(shared);
  saveNow();
  if (
    previous &&
    (previous.left || previous.right) &&
    (previous.left !== shared.left || previous.right !== shared.right)
  ) {
    showToast('Opened a shared comparison', {
      action: { label: 'Restore my draft', run: () => restoreDraft(previous) }
    });
  }
}

async function loadShared(shared: SharedState): Promise<void> {
  setSide('left', shared.left);
  setSide('right', shared.right);
  applyOptions(shared.options);
  // The layout is the reader's choice: phones always open in unified view.
  if (isNarrow()) {
    setView('unified');
  } else if (shared.view === 'split' || shared.view === 'unified') {
    setView(shared.view);
  }
  await compare({ scroll: true });
}

/* Wiring */

function wireEvents(): void {
  for (const side of ['left', 'right'] as const) {
    inputs[side].addEventListener('input', () => {
      updateMeta(side);
      afterTextChange();
    });
    setupFileLoading(side, (target, text, name) => {
      setSide(target, text, name);
      afterTextChange();
      showToast(`Loaded ${name}`);
      if (state.result) void compare();
    });
  }
  preventStrayDrops();

  compareButton.addEventListener('click', () => void compare({ scroll: true }));
  byId('swap-btn').addEventListener('click', swapSides);
  byId('clear-btn').addEventListener('click', clearSides);
  byId('example-btn').addEventListener('click', loadExample);
  byId('placeholder-example-btn').addEventListener('click', loadExample);
  byId('stale-update-btn').addEventListener('click', () => void compare());
  byId('copy-link-btn').addEventListener('click', () => void copyLink());
  byId('copy-patch-btn').addEventListener('click', () => void copyPatch());
  byId('download-patch-btn').addEventListener('click', downloadPatch);

  for (const [key, input] of Object.entries(optionInputs)) {
    input.addEventListener('change', () => {
      state.options = { ...state.options, [key]: input.checked };
      scheduleSave();
      if (state.result) void compare();
    });
  }

  for (const [view, button] of Object.entries(viewButtons)) {
    button.addEventListener('click', () => {
      if (state.view === view) return;
      setView(view as View);
      scheduleSave();
      if (state.result && !state.result.identical) {
        changeNav.set(renderDiff(output, state.result, state.view));
      }
    });
  }

  setupDiffSelection(output);

  byId('prev-change').addEventListener('click', () => changeNav.step(-1));
  byId('next-change').addEventListener('click', () => changeNav.step(1));

  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      void compare({ scroll: true });
      return;
    }
    const direction = changeKeyDirection(event);
    if (direction && !results.hidden && changeNav.total > 0) {
      event.preventDefault();
      changeNav.step(direction);
    }
  });

  window.addEventListener('hashchange', async () => {
    const previous = currentDraft();
    const shared = await readSharedState();
    if (shared) await openShared(shared, previous);
  });

  window.addEventListener('pagehide', saveNow);
}

/** J/K or Alt+Down/Alt+Up move between changes, unless the reader is typing. */
function changeKeyDirection(event: KeyboardEvent): 1 | -1 | 0 {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey) return 0;
  const target = event.target as HTMLElement | null;
  if (
    target?.closest('textarea, input, select, [contenteditable]') ||
    target?.isContentEditable
  ) {
    return 0;
  }
  if (event.altKey) {
    if (event.key === 'ArrowDown') return 1;
    if (event.key === 'ArrowUp') return -1;
    return 0;
  }
  const key = event.key.toLowerCase();
  if (key === 'j') return 1;
  if (key === 'k') return -1;
  return 0;
}

function showPlatformHints(): void {
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } })
      .userAgentData?.platform ?? navigator.platform;
  if (/mac|iphone|ipad/i.test(platform)) {
    byId('compare-kbd-mod').textContent = '⌘';
  }
}

async function init(): Promise<void> {
  showPlatformHints();
  wireEvents();
  updateMeta('left');
  updateMeta('right');
  setView(isNarrow() ? 'unified' : 'split');

  const hasHash = window.location.hash.length > 1;
  const shared = hasHash ? await readSharedState() : null;
  if (shared) {
    await openShared(shared, savedDraft());
    return;
  }
  if (hasHash) {
    clearShareHash();
    showToast('That share link is invalid or incomplete.', { tone: 'warning' });
  }

  const saved = loadState();
  if (!saved) return;

  if (saved.view) setView(saved.view);
  applyOptions(saved.options);
  setSide('left', saved.left ?? '');
  setSide('right', saved.right ?? '');
  if (saved.compared && (saved.left || saved.right)) await compare();
}

void init();
