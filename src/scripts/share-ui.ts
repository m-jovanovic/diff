import { decodeState, encodeState, type SharedState } from '../lib/share';

/** Links longer than this may be cut off by chat apps and URL shorteners. */
export const LONG_LINK_CHARS = 60_000;

/** Decode the current location hash. Returns null when there is nothing valid. */
export async function readSharedState(): Promise<SharedState | null> {
  const encoded = window.location.hash.slice(1);
  if (!encoded) return null;
  try {
    const state = await decodeState(encoded);
    if (!state) return null;
    return typeof state.left === 'string' && typeof state.right === 'string'
      ? state
      : null;
  } catch {
    return null;
  }
}

/** Put the state into the hash (without a history entry) and return the URL. */
export async function writeShareUrl(state: SharedState): Promise<string> {
  const encoded = await encodeState(state);
  const url = new URL(window.location.href);
  url.hash = encoded;
  history.replaceState(history.state, '', url);
  return url.toString();
}

/** Drop a stale share hash once the user edits, so a refresh keeps their work. */
export function clearShareHash(): void {
  if (!window.location.hash) return;
  const { pathname, search } = window.location;
  history.replaceState(history.state, '', pathname + search);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fall back to a temporary selection for browsers without the async API.
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.className = 'sr-only';
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}
