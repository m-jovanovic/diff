/**
 * Public contract of the diff engine. The UI depends only on these types and
 * on `computeDiff` from `./index`. Change this file deliberately.
 */

/** A run of characters inside one line. `changed` marks inline highlights. */
export interface Segment {
  text: string;
  changed: boolean;
}

export type LineKind = 'equal' | 'added' | 'removed';

/** One rendered line. Text never includes the trailing line break. */
export interface DiffLine {
  kind: LineKind;
  /** 1-based line number in the left (original) text, null for added lines. */
  oldNumber: number | null;
  /** 1-based line number in the right (changed) text, null for removed lines. */
  newNumber: number | null;
  /**
   * The line split into segments. Equal lines have one unchanged segment.
   * Removed/added lines that pair up with a counterpart carry inline
   * highlights (changed: true) for the parts that differ.
   */
  segments: Segment[];
}

/** One row of the side-by-side view. A null side renders as an empty filler. */
export interface SplitRow {
  left: DiffLine | null;
  right: DiffLine | null;
}

export interface DiffOptions {
  /** Treat lines that differ only in whitespace as equal. */
  ignoreWhitespace: boolean;
  /** Treat lines that differ only in letter case as equal. */
  ignoreCase: boolean;
}

export interface DiffStats {
  /** Number of added lines. */
  added: number;
  /** Number of removed lines. */
  removed: number;
  /** Number of unchanged lines. */
  unchanged: number;
}

export interface DiffResult {
  /** Lines in unified order: removed lines come before the added lines that replace them. */
  lines: DiffLine[];
  /** Rows for the side-by-side view, removed/added lines paired where possible. */
  rows: SplitRow[];
  stats: DiffStats;
  /** True when the two inputs are equal under the given options. */
  identical: boolean;
  /**
   * True when the inputs were too different for an exact diff in reasonable
   * time and some regions were matched approximately (still a valid diff,
   * just not always the smallest one).
   */
  approximate?: boolean;
}

export const defaultOptions: DiffOptions = {
  ignoreWhitespace: false,
  ignoreCase: false
};
