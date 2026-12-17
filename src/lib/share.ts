import type { DiffOptions } from './diff/types';

/** Everything a share link restores. */
export interface SharedState {
  left: string;
  right: string;
  options?: Partial<DiffOptions>;
  view?: 'split' | 'unified';
}

/**
 * Encode state into a URL-safe string for the location hash.
 * Stub implementation: uncompressed base64url JSON.
 */
export async function encodeState(state: SharedState): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(state));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Decode a value produced by `encodeState`. Returns null for anything invalid. */
export async function decodeState(encoded: string): Promise<SharedState | null> {
  try {
    const base64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(base64);
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes));
    if (typeof parsed?.left !== 'string' || typeof parsed?.right !== 'string') return null;
    return parsed as SharedState;
  } catch {
    return null;
  }
}
