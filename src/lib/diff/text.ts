import type { DiffOptions } from './types';

/** Convert Windows (CRLF) and classic Mac (CR) line breaks to LF. */
export function normalizeNewlines(value: string): string {
  return value.indexOf('\r') === -1 ? value : value.replace(/\r\n?/g, '\n');
}

/**
 * Split text into lines without their line breaks.
 *
 * A single trailing line break terminates the last line instead of starting a
 * new, empty one, so `"a\nb\n"` and `"a\nb"` both give `["a", "b"]`. That means
 * a missing newline at the end of the file is never reported as a change, and
 * no phantom empty line shows up at the bottom of the diff. Blank lines that
 * the text really contains are kept: `"a\n\n"` gives `["a", ""]`.
 * The empty string has no lines at all.
 */
export function splitLines(value: string): string[] {
  const text = normalizeNewlines(value);
  if (text === '') return [];
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

const WHITESPACE = /\s+/g;

/**
 * Build the comparison key for a line under the given options. Two lines are
 * equal when their keys are equal. `ignoreWhitespace` drops every whitespace
 * character (like `git diff -w`), `ignoreCase` compares lowercase forms.
 */
export function lineKeyFn(options: DiffOptions): (line: string) => string {
  const { ignoreWhitespace, ignoreCase } = options;
  if (ignoreWhitespace && ignoreCase)
    return (line) => line.replace(WHITESPACE, '').toLowerCase();
  if (ignoreWhitespace) return (line) => line.replace(WHITESPACE, '');
  if (ignoreCase) return (line) => line.toLowerCase();
  return (line) => line;
}

/**
 * Map every line of both texts to a small integer so that lines with equal
 * keys share an id. Diffing integer arrays is much faster than diffing strings
 * through a custom comparator.
 */
export function internLines(
  oldLines: readonly string[],
  newLines: readonly string[],
  key: (line: string) => string
): { oldIds: number[]; newIds: number[] } {
  const ids = new Map<string, number>();
  const toId = (line: string): number => {
    const k = key(line);
    let id = ids.get(k);
    if (id === undefined) {
      id = ids.size;
      ids.set(k, id);
    }
    return id;
  };
  return { oldIds: oldLines.map(toId), newIds: newLines.map(toId) };
}
