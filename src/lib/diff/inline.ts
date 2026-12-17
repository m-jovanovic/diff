import { diffArrays } from 'diff';
import type { DiffOptions, Segment } from './types';

/**
 * Below this share of common non-whitespace characters two paired lines are
 * treated as unrelated: no inline highlights, the line kind alone marks them.
 */
export const INLINE_SIMILARITY_THRESHOLD = 0.4;

/** Lines longer than this (in UTF-16 code units) skip inline highlighting. */
export const MAX_INLINE_LINE_LENGTH = 2_000;

/** Give up on a token diff past this many inserted plus deleted tokens. */
const MAX_TOKEN_EDITS = 400;

/**
 * Words (letters, digits, marks, underscore), runs of whitespace, and any other
 * single code point (punctuation, symbols, emoji) each form one token.
 */
const TOKEN = /[\p{L}\p{N}\p{M}_]+|\s+|[^\p{L}\p{N}\p{M}_\s]/gu;
const ALL_WHITESPACE = /^\s+$/;

export function tokenize(line: string): string[] {
  return line.match(TOKEN) ?? [];
}

export interface InlinePair {
  left: Segment[];
  right: Segment[];
}

/** One unchanged segment covering the whole line. */
export function plainSegments(text: string): Segment[] {
  return [{ text, changed: false }];
}

/**
 * Word-level highlights for a removed line and the added line it pairs with.
 * Returns null when the lines are too long or too different to highlight, in
 * which case the caller should show both lines without inline highlights.
 * The segments of each side always concatenate to exactly that side's text.
 */
export function inlineHighlights(
  oldText: string,
  newText: string,
  options: DiffOptions
): InlinePair | null {
  if (
    oldText.length > MAX_INLINE_LINE_LENGTH ||
    newText.length > MAX_INLINE_LINE_LENGTH
  ) {
    return null;
  }
  const oldTokens = tokenize(oldText);
  const newTokens = tokenize(newText);
  if (oldTokens.length === 0 || newTokens.length === 0) return null;

  const comparator = tokenComparator(options);
  const changes = diffArrays(oldTokens, newTokens, {
    comparator,
    maxEditLength: MAX_TOKEN_EDITS
  });
  if (!changes) return null;

  const left: Segment[] = [];
  const right: Segment[] = [];
  let oi = 0;
  let ni = 0;
  let commonChars = 0;
  for (const change of changes) {
    if (change.added) {
      pushTokens(right, newTokens, ni, change.count, true, options);
      ni += change.count;
    } else if (change.removed) {
      pushTokens(left, oldTokens, oi, change.count, true, options);
      oi += change.count;
    } else {
      commonChars += visibleLength(oldTokens, oi, change.count);
      commonChars += visibleLength(newTokens, ni, change.count);
      pushTokens(left, oldTokens, oi, change.count, false, options);
      pushTokens(right, newTokens, ni, change.count, false, options);
      oi += change.count;
      ni += change.count;
    }
  }

  const total =
    visibleLength(oldTokens, 0, oldTokens.length) +
    visibleLength(newTokens, 0, newTokens.length);
  // Whitespace-only lines have nothing visible to compare, keep their highlights.
  if (total > 0 && commonChars / total < INLINE_SIMILARITY_THRESHOLD)
    return null;

  return { left: tidy(left), right: tidy(right) };
}

function tokenComparator(
  options: DiffOptions
): (a: string, b: string) => boolean {
  const { ignoreCase, ignoreWhitespace } = options;
  return (a, b) => {
    if (a === b) return true;
    if (ignoreWhitespace && ALL_WHITESPACE.test(a) && ALL_WHITESPACE.test(b))
      return true;
    return ignoreCase && a.toLowerCase() === b.toLowerCase();
  };
}

function pushTokens(
  target: Segment[],
  tokens: readonly string[],
  start: number,
  count: number,
  changed: boolean,
  options: DiffOptions
): void {
  for (let k = start; k < start + count; k++) {
    const text = tokens[k]!;
    // With ignoreWhitespace on, inserted or deleted whitespace is not a change.
    const isChange =
      changed && !(options.ignoreWhitespace && ALL_WHITESPACE.test(text));
    target.push({ text, changed: isChange });
  }
}

/** Count characters that are not whitespace in tokens[start, start + count). */
function visibleLength(
  tokens: readonly string[],
  start: number,
  count: number
): number {
  let length = 0;
  for (let k = start; k < start + count; k++) {
    const token = tokens[k]!;
    if (!ALL_WHITESPACE.test(token)) length += token.length;
  }
  return length;
}

/**
 * Merge neighbours with the same flag, then fold whitespace that sits between
 * two highlighted runs into one highlight, so "foo bar" replaced by "baz qux"
 * reads as one change instead of two with a gap.
 */
function tidy(segments: Segment[]): Segment[] {
  const merged = merge(segments);
  for (let k = 1; k < merged.length - 1; k++) {
    const segment = merged[k]!;
    if (
      !segment.changed &&
      ALL_WHITESPACE.test(segment.text) &&
      merged[k - 1]!.changed &&
      merged[k + 1]!.changed
    ) {
      segment.changed = true;
    }
  }
  return merge(merged);
}

export function merge(segments: readonly Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const segment of segments) {
    if (segment.text === '') continue;
    const last = out[out.length - 1];
    if (last && last.changed === segment.changed) last.text += segment.text;
    else out.push({ text: segment.text, changed: segment.changed });
  }
  return out;
}
