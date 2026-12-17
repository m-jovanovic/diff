import { describe, expect, it } from 'vitest';
import { planBlocks } from './collapse';

const fromPattern = (pattern: string) => {
  const equal = [...pattern].map((c) => c === '=');
  return planBlocks(equal.length, (i) => equal[i]!);
};

describe('planBlocks', () => {
  it('keeps short unchanged runs visible', () => {
    expect(fromPattern('+=====+')).toEqual([
      { kind: 'show', start: 0, end: 7 }
    ]);
  });

  it('collapses the middle of a long unchanged run', () => {
    expect(fromPattern('+' + '='.repeat(20) + '+')).toEqual([
      { kind: 'show', start: 0, end: 4 },
      { kind: 'hide', start: 4, end: 18 },
      { kind: 'show', start: 18, end: 22 }
    ]);
  });

  it('keeps context only toward the change at the edges', () => {
    expect(fromPattern('='.repeat(10) + '-' + '='.repeat(10))).toEqual([
      { kind: 'hide', start: 0, end: 7 },
      { kind: 'show', start: 7, end: 14 },
      { kind: 'hide', start: 14, end: 21 }
    ]);
  });

  it('returns nothing for an empty diff', () => {
    expect(planBlocks(0, () => true)).toEqual([]);
  });
});
