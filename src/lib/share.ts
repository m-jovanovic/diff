import type { DiffOptions } from './diff/types';

/** Everything a share link restores. */
export interface SharedState {
  left: string;
  right: string;
  options?: Partial<DiffOptions>;
  view?: 'split' | 'unified';
}

/**
 * Share links carry the state in the URL hash as
 * `1.<base64url(deflate-raw(json))>`. The version prefix lets the format change
 * later without breaking old links.
 */
const VERSION_PREFIX = '1.';

/** Largest decompressed payload a link may expand to, defuses zip bombs. */
export const MAX_SHARE_BYTES = 2 * 1024 * 1024;

/** Longest encoded value worth looking at, anything longer is rejected unread. */
const MAX_ENCODED_LENGTH = 4 * 1024 * 1024;

const BASE64URL = /^[A-Za-z0-9_-]*$/;

/** The state is larger than any link `decodeState` would open. */
export class ShareTooLargeError extends Error {
  constructor(readonly bytes: number) {
    super(`Shared state is ${bytes} bytes, over the ${MAX_SHARE_BYTES} limit.`);
    this.name = 'ShareTooLargeError';
  }
}

/**
 * Encode state into a URL-safe string for the location hash. Throws
 * `ShareTooLargeError` instead of producing a link that could never be opened.
 */
export async function encodeState(state: SharedState): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(sanitize(state)));
  if (json.byteLength > MAX_SHARE_BYTES) {
    throw new ShareTooLargeError(json.byteLength);
  }
  const compressed = await compress(json);
  return VERSION_PREFIX + toBase64Url(compressed);
}

/**
 * Decode a value produced by `encodeState` (a leading `#` is allowed).
 * Returns null for anything invalid: wrong version, bad base64, corrupt or
 * oversized data, or an unexpected shape. Never throws.
 */
export async function decodeState(
  encoded: string
): Promise<SharedState | null> {
  try {
    if (typeof encoded !== 'string') return null;
    let value = encoded.startsWith('#') ? encoded.slice(1) : encoded;
    if (!value.startsWith(VERSION_PREFIX)) return null;
    value = value.slice(VERSION_PREFIX.length);
    if (
      value.length === 0 ||
      value.length > MAX_ENCODED_LENGTH ||
      !BASE64URL.test(value)
    ) {
      return null;
    }
    const bytes = fromBase64Url(value);
    if (!bytes) return null;
    const json = await decompress(bytes, MAX_SHARE_BYTES);
    if (json === null) return null;
    const text = new TextDecoder('utf-8', { fatal: true }).decode(json);
    return validate(JSON.parse(text));
  } catch {
    return null;
  }
}

/** Keep only known fields, so nothing unexpected ends up in a link. */
function sanitize(state: SharedState): SharedState {
  const out: SharedState = {
    left: String(state.left),
    right: String(state.right)
  };
  if (state.options) {
    const options: Partial<DiffOptions> = {};
    if (typeof state.options.ignoreWhitespace === 'boolean') {
      options.ignoreWhitespace = state.options.ignoreWhitespace;
    }
    if (typeof state.options.ignoreCase === 'boolean') {
      options.ignoreCase = state.options.ignoreCase;
    }
    if (Object.keys(options).length > 0) out.options = options;
  }
  if (state.view === 'split' || state.view === 'unified') out.view = state.view;
  return out;
}

/** Strict shape check: any unknown key or wrong type rejects the whole state. */
function validate(value: unknown): SharedState | null {
  if (!isPlainObject(value)) return null;
  for (const key of Object.keys(value)) {
    if (
      key !== 'left' &&
      key !== 'right' &&
      key !== 'options' &&
      key !== 'view'
    ) {
      return null;
    }
  }
  const { left, right, options, view } = value;
  if (typeof left !== 'string' || typeof right !== 'string') return null;

  const state: SharedState = { left, right };
  if (options !== undefined) {
    if (!isPlainObject(options)) return null;
    const parsed: Partial<DiffOptions> = {};
    for (const [key, flag] of Object.entries(options)) {
      if (typeof flag !== 'boolean') return null;
      if (key === 'ignoreWhitespace') parsed.ignoreWhitespace = flag;
      else if (key === 'ignoreCase') parsed.ignoreCase = flag;
      else return null;
    }
    state.options = parsed;
  }
  if (view !== undefined) {
    if (view !== 'split' && view !== 'unified') return null;
    state.view = view;
  }
  return state;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

async function compress(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Inflate at most `limit` bytes. Returns null when the data is corrupt or
 * expands past the limit, without ever holding more than the limit in memory.
 */
async function decompress(
  bytes: Uint8Array,
  limit: number
): Promise<Uint8Array | null> {
  const reader = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function fromBase64Url(value: string): Uint8Array | null {
  // No valid base64 string has a length of 1 modulo 4.
  if (value.length % 4 === 1) return null;
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
