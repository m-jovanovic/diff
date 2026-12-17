import { describe, expect, it } from 'vitest';
import { alignBlock } from './align';
import { MAX_INLINE_LINE_LENGTH } from './inline';
import { defaultOptions } from './types';

const options = { ...defaultOptions };

describe('alignBlock', () => {
  it('aligns an edited line past an inserted one by similarity', () => {
    const pairs = alignBlock(
      ['const total = price * count;'],
      ['// compute the total', 'const total = price * quantity;'],
      options
    );
    expect(pairs).toEqual([[0, 1]]);
  });

  it('pairs by position once the deadline has passed', () => {
    const pairs = alignBlock(
      ['const total = price * count;'],
      ['// compute the total', 'const total = price * quantity;'],
      options,
      0
    );
    expect(pairs).toEqual([[0, 0]]);
  });

  it('pairs by position when a line is too long to highlight', () => {
    const long = 'x '.repeat(MAX_INLINE_LINE_LENGTH);
    const pairs = alignBlock(
      ['const total = price * count;', long],
      ['// compute the total', 'const total = price * quantity;', long],
      options
    );
    expect(pairs).toEqual([
      [0, 0],
      [1, 1]
    ]);
  });

  it('pairs by position when the block holds too much text', () => {
    const line = (i: number) => `${i} ${'word '.repeat(390)}`;
    const removed = Array.from({ length: 60 }, (_, i) => line(i));
    const added = ['inserted', ...removed];
    const pairs = alignBlock(removed, added, options);
    expect(pairs[0]).toEqual([0, 0]);
    expect(pairs).toHaveLength(60);
  });
});
