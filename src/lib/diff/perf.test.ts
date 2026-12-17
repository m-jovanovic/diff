import { describe, expect, it } from 'vitest';
import { computeDiff, type DiffResult } from './index';

/**
 * Large inputs must stay fast enough for a browser main thread. The limit is
 * generous so slow CI runners do not flake; locally these take 100 to 250 ms.
 */
const LIMIT_MS = 1_000;
const LINES = 20_000;

function rng(seed: number): () => number {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

function timed(
  left: string,
  right: string
): { ms: number; result: DiffResult } {
  const start = performance.now();
  const result = computeDiff(left, right);
  return { ms: performance.now() - start, result };
}

describe('performance', () => {
  const rand = rng(42);
  const base = Array.from(
    { length: LINES },
    (_, i) =>
      `line ${i} value ${Math.floor(rand() * 1e6)} with some text to compare`
  );
  const baseText = base.join('\n');

  it('uses about 1 MB of input', () => {
    expect(baseText.length).toBeGreaterThan(900_000);
  });

  it('diffs 20k lines with scattered edits', () => {
    const edited = base.map((line) =>
      rand() < 0.05 ? line + ' changed' : line
    );
    const { ms, result } = timed(baseText, edited.join('\n'));
    expect(ms).toBeLessThan(LIMIT_MS);
    const changed = edited.filter((line, i) => line !== base[i]).length;
    expect(result.stats.added).toBe(changed);
    expect(result.stats.removed).toBe(changed);
    expect(result.stats.unchanged).toBe(LINES - changed);
  });

  it('diffs 20k lines where a third of them changed', () => {
    const edited = base.map((line) =>
      rand() < 0.3 ? line.replace('value', 'VALUE') : line
    );
    const { ms, result } = timed(baseText, edited.join('\n'));
    expect(ms).toBeLessThan(LIMIT_MS);
    expect(result.stats.unchanged + result.stats.added).toBe(LINES);
  });

  it('diffs 20k lines against 20k unrelated lines', () => {
    const other = Array.from(
      { length: LINES },
      (_, i) => `other ${i} ${rand()}`
    ).join('\n');
    const { ms, result } = timed(baseText, other);
    expect(ms).toBeLessThan(LIMIT_MS);
    expect(result.stats).toEqual({
      added: LINES,
      removed: LINES,
      unchanged: 0
    });
  });

  it('diffs 20k lines built from a handful of repeated lines', () => {
    const vocab = [
      '{',
      '}',
      '',
      '  return x;',
      '  if (a) {',
      '  }',
      'foo',
      'bar'
    ];
    const pick = () => vocab[Math.floor(rand() * vocab.length)];
    const left = Array.from({ length: LINES }, pick).join('\n');
    const right = Array.from({ length: LINES }, pick).join('\n');
    const { ms, result } = timed(left, right);
    expect(ms).toBeLessThan(LIMIT_MS);
    expect(result.stats.unchanged + result.stats.removed).toBe(LINES);
  });

  it('aligns many uneven change blocks', () => {
    const edited = base.flatMap((line, i) =>
      i % 200 < 90
        ? [line.replace('text', 'TEXT')]
        : i % 200 < 100
          ? []
          : [line]
    );
    const { ms, result } = timed(baseText, edited.join('\n'));
    expect(ms).toBeLessThan(LIMIT_MS);
    expect(result.stats.removed).toBe(LINES / 2);
  });

  it('diffs a 1 MB single line', () => {
    const line = 'word '.repeat(200_000);
    const { ms, result } = timed(line, line + 'x');
    expect(ms).toBeLessThan(LIMIT_MS);
    expect(result.stats).toEqual({ added: 1, removed: 1, unchanged: 0 });
  });

  it('diffs many long lines that all need inline highlights', () => {
    const lines = Array.from(
      { length: 500 },
      (_, i) => 'abc def '.repeat(240) + i
    );
    const edited = lines.map((line) => line.replace('abc', 'abd'));
    const { ms } = timed(lines.join('\n'), edited.join('\n'));
    expect(ms).toBeLessThan(LIMIT_MS);
  });

  it('pairs a block of very long, uneven lines without stalling', () => {
    const words = (seed: number, count: number) => {
      const next = rng(seed);
      return Array.from(
        { length: count },
        () => `w${Math.floor(next() * 5000)}`
      ).join(' ');
    };
    const removed = Array.from({ length: 100 }, (_, i) => words(i + 1, 3000));
    const added = removed.slice(1).map((line) => line + ' tail');
    const { ms, result } = timed(removed.join('\n'), added.join('\n'));
    // Similarity alignment took about 650 ms here, pairing by position 2 ms.
    expect(ms).toBeLessThan(250);
    expect(result.stats).toEqual({ added: 99, removed: 100, unchanged: 0 });
  });
});
