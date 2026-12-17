import { describe, expect, it } from 'vitest';
import {
  decodeState,
  encodeState,
  MAX_SHARE_BYTES,
  ShareTooLargeError,
  type SharedState
} from './share';

/** Build a `1.` link from an arbitrary JSON value, bypassing encodeState's sanitizing. */
async function rawLink(payload: string | Uint8Array): Promise<string> {
  const bytes =
    typeof payload === 'string' ? new TextEncoder().encode(payload) : payload;
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw'));
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = '';
  for (let i = 0; i < compressed.length; i += 0x8000) {
    binary += String.fromCharCode(...compressed.subarray(i, i + 0x8000));
  }
  return (
    '1.' +
    btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  );
}

describe('share round trip', () => {
  it('restores the full state', async () => {
    const state: SharedState = {
      left: 'hello\nworld\n',
      right: 'hello\nthere\n',
      options: { ignoreWhitespace: true, ignoreCase: false },
      view: 'unified'
    };
    const encoded = await encodeState(state);
    expect(encoded.startsWith('1.')).toBe(true);
    expect(encoded).toMatch(/^1\.[A-Za-z0-9_-]+$/);
    expect(await decodeState(encoded)).toEqual(state);
  });

  it('restores a minimal state', async () => {
    const state = { left: '', right: '' };
    expect(await decodeState(await encodeState(state))).toEqual(state);
  });

  it('keeps unicode, emoji, CRLF and control characters exact', async () => {
    const state = {
      left: 'naïve café\r\n🚀 日本語 é\u0000\t',
      right: '👩‍👩‍👧   \\ "quotes" </script>'
    };
    expect(await decodeState(await encodeState(state))).toEqual(state);
  });

  it('accepts a leading hash', async () => {
    const encoded = await encodeState({ left: 'a', right: 'b' });
    expect(await decodeState('#' + encoded)).toEqual({ left: 'a', right: 'b' });
  });

  it('compresses repetitive text well', async () => {
    const text = 'the same line over and over\n'.repeat(2_000);
    const encoded = await encodeState({
      left: text,
      right: text + 'one more\n'
    });
    expect(encoded.length).toBeLessThan(2_000);
    expect((await decodeState(encoded))?.right).toBe(text + 'one more\n');
  });

  it('round-trips a large payload', async () => {
    let seed = 1;
    const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % 1000;
    const text = Array.from({ length: 20_000 }, () => `line ${rand()}`).join(
      '\n'
    );
    const decoded = await decodeState(
      await encodeState({ left: text, right: '' })
    );
    expect(decoded?.left).toBe(text);
  });

  it('refuses to encode state that no link could open', async () => {
    // Short text, long JSON: every control character becomes a 6-byte escape.
    const state = { left: '\u0001'.repeat(400_000), right: '' };
    await expect(encodeState(state)).rejects.toBeInstanceOf(ShareTooLargeError);
    // Multi-byte text counts in UTF-8 bytes, not characters.
    await expect(
      encodeState({ left: 'ж'.repeat(1_100_000), right: '' })
    ).rejects.toBeInstanceOf(ShareTooLargeError);
  });

  it('encodes state right at the size limit into a link that opens', async () => {
    const overhead = JSON.stringify({ left: '', right: '' }).length;
    const state = { left: 'a'.repeat(MAX_SHARE_BYTES - overhead), right: '' };
    const decoded = await decodeState(await encodeState(state));
    expect(decoded?.left.length).toBe(state.left.length);
    await expect(encodeState({ ...state, right: 'b' })).rejects.toBeInstanceOf(
      ShareTooLargeError
    );
  });

  it('drops unknown fields when encoding', async () => {
    const state = {
      left: 'a',
      right: 'b',
      options: { ignoreCase: true, extra: 1 },
      view: 'sideways',
      secret: 'x'
    } as unknown as SharedState;
    expect(await decodeState(await encodeState(state))).toEqual({
      left: 'a',
      right: 'b',
      options: { ignoreCase: true }
    });
  });
});

describe('share rejects bad input', () => {
  it('rejects empty, unversioned and wrong-version values', async () => {
    const valid = await encodeState({ left: 'a', right: 'b' });
    expect(await decodeState('')).toBeNull();
    expect(await decodeState('1.')).toBeNull();
    expect(await decodeState(valid.slice(2))).toBeNull();
    expect(await decodeState('2.' + valid.slice(2))).toBeNull();
  });

  it('rejects garbage', async () => {
    for (const value of [
      '1.!!!!',
      '1.a',
      '1.abc$def',
      '1.AAAA',
      '1.////',
      '1.' + 'A'.repeat(100),
      'not a link at all',
      '1.eyJsZWZ0IjoiYSJ9' // base64 JSON without compression
    ]) {
      expect(await decodeState(value)).toBeNull();
    }
  });

  it('rejects non-string input without throwing', async () => {
    expect(await decodeState(undefined as never)).toBeNull();
    expect(await decodeState(42 as never)).toBeNull();
  });

  it('rejects tampered links', async () => {
    const encoded = await encodeState({
      left: 'some text on the left side',
      right: 'some text on the right side'
    });
    let rejectedOrValid = 0;
    for (let i = 2; i < encoded.length; i++) {
      const flipped = encoded[i] === 'A' ? 'B' : 'A';
      const tampered = encoded.slice(0, i) + flipped + encoded.slice(i + 1);
      const decoded = await decodeState(tampered);
      // Tampering either fails cleanly or still yields a well-formed state.
      if (
        decoded === null ||
        (typeof decoded.left === 'string' && typeof decoded.right === 'string')
      ) {
        rejectedOrValid++;
      }
    }
    expect(rejectedOrValid).toBe(encoded.length - 2);
    expect(await decodeState(encoded.slice(0, encoded.length - 5))).toBeNull();
    expect(await decodeState(encoded + 'AAAA')).toBeNull();
  });

  it('rejects payloads that expand past the size cap', async () => {
    const bomb = await rawLink(
      JSON.stringify({ left: 'a'.repeat(MAX_SHARE_BYTES), right: '' })
    );
    expect(bomb.length).toBeLessThan(10_000);
    expect(await decodeState(bomb)).toBeNull();
  });

  it('accepts payloads just under the size cap', async () => {
    const left = 'a'.repeat(MAX_SHARE_BYTES - 100);
    const decoded = await decodeState(
      await rawLink(JSON.stringify({ left, right: '' }))
    );
    expect(decoded?.left.length).toBe(left.length);
  });

  it('rejects invalid JSON and invalid UTF-8', async () => {
    expect(await decodeState(await rawLink('{"left":"a",'))).toBeNull();
    expect(
      await decodeState(await rawLink(new Uint8Array([0x7b, 0xff, 0xfe, 0x7d])))
    ).toBeNull();
  });

  it('rejects states with the wrong shape', async () => {
    const shapes: unknown[] = [
      null,
      [],
      'text',
      42,
      { left: 'a' },
      { right: 'b' },
      { left: 1, right: 'b' },
      { left: 'a', right: null },
      { left: 'a', right: 'b', extra: true },
      { left: 'a', right: 'b', options: null },
      { left: 'a', right: 'b', options: [] },
      { left: 'a', right: 'b', options: { ignoreCase: 'yes' } },
      { left: 'a', right: 'b', options: { ignoreCase: 1 } },
      { left: 'a', right: 'b', options: { unknown: true } },
      { left: 'a', right: 'b', view: 'sideways' },
      { left: 'a', right: 'b', view: null }
    ];
    for (const shape of shapes) {
      expect(
        await decodeState(await rawLink(JSON.stringify(shape)))
      ).toBeNull();
    }
    expect(
      await decodeState(
        await rawLink('{"left":"a","right":"b","__proto__":{"x":1}}')
      )
    ).toBeNull();
  });

  it('accepts every valid optional combination', async () => {
    const states: SharedState[] = [
      { left: 'a', right: 'b', view: 'split' },
      { left: 'a', right: 'b', options: {} },
      { left: 'a', right: 'b', options: { ignoreWhitespace: false } }
    ];
    for (const state of states) {
      expect(await decodeState(await rawLink(JSON.stringify(state)))).toEqual(
        state
      );
    }
  });
});
