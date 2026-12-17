import type { DiffOptions } from '../lib/diff/types';
import type { View } from './render';

const KEY = 'diff:v1';

export interface SavedState {
  left: string;
  right: string;
  options: DiffOptions;
  view: View | null;
  /** Whether a comparison was showing, so a refresh can restore it. */
  compared: boolean;
}

/** Read saved work. Anything malformed is ignored. */
export function loadState(): Partial<SavedState> | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== 'object') return null;
    const value = data as Record<string, unknown>;
    const options = (value.options ?? {}) as Record<string, unknown>;
    return {
      left: typeof value.left === 'string' ? value.left : '',
      right: typeof value.right === 'string' ? value.right : '',
      options: {
        ignoreWhitespace: options.ignoreWhitespace === true,
        ignoreCase: options.ignoreCase === true
      },
      view:
        value.view === 'split' || value.view === 'unified' ? value.view : null,
      compared: value.compared === true
    };
  } catch {
    return null;
  }
}

/**
 * Save work. When the draft does not fit, drop the older saved one, so a
 * refresh never brings back stale text in its place. Never throws.
 */
export function saveState(state: SavedState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage is full or blocked. Losing a draft beats breaking the page.
    try {
      localStorage.removeItem(KEY);
    } catch {
      // Storage is blocked entirely, so there is nothing stale to remove.
    }
  }
}
