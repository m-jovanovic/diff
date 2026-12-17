import { applyPatch, createTwoFilesPatch, FILE_HEADERS_ONLY } from 'diff';
import { describe, expect, it } from 'vitest';
import { computeDiff, type DiffOptions } from './diff';
import { createUnifiedPatch } from './patch';

function patchOf(
  left: string,
  right: string,
  options: Partial<DiffOptions> = {}
): string {
  return createUnifiedPatch(left, right, computeDiff(left, right, options));
}

const numbered = (count: number, edit?: (n: number) => string | null) =>
  Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    return edit ? edit(n) : `line ${n}`;
  })
    .filter((line): line is string => line !== null)
    .join('\n') + '\n';

describe('createUnifiedPatch', () => {
  it('matches jsdiff for a plain edit', () => {
    const left = numbered(20);
    const right = numbered(20, (n) => (n === 10 ? 'line ten' : `line ${n}`));
    const expected = createTwoFilesPatch(
      'original',
      'changed',
      left,
      right,
      undefined,
      undefined,
      { context: 3, headerOptions: FILE_HEADERS_ONLY }
    );
    expect(patchOf(left, right)).toBe(expected);
  });

  it('writes standard headers and hunk ranges', () => {
    const patch = patchOf('a\nb\nc\n', 'a\nB\nc\n');
    expect(patch).toBe(
      [
        '--- original',
        '+++ changed',
        '@@ -1,3 +1,3 @@',
        ' a',
        '-b',
        '+B',
        ' c',
        ''
      ].join('\n')
    );
  });

  it('merges changes that share context and splits distant ones', () => {
    const near = numbered(30, (n) =>
      n === 10 || n === 16 ? `edited ${n}` : `line ${n}`
    );
    expect(patchOf(numbered(30), near).match(/^@@/gm)).toHaveLength(1);

    const far = numbered(30, (n) =>
      n === 5 || n === 25 ? `edited ${n}` : `line ${n}`
    );
    expect(patchOf(numbered(30), far).match(/^@@/gm)).toHaveLength(2);
  });

  it('applies back to the changed text', () => {
    const left = numbered(80);
    const right = numbered(80, (n) => {
      if (n === 1) return 'first';
      if (n === 33) return null;
      if (n === 50) return 'line 50\ninserted';
      if (n === 80) return 'last';
      return `line ${n}`;
    });
    expect(applyPatch(left, patchOf(left, right))).toBe(right);
  });

  it('handles insertions into an empty text', () => {
    const patch = patchOf('', 'one\ntwo\n');
    expect(patch).toContain('@@ -0,0 +1,2 @@');
    expect(applyPatch('', patch)).toBe('one\ntwo\n');
  });

  it('marks a missing newline at the end', () => {
    const patch = patchOf('a\nb', 'a\nc');
    expect(patch).toBe(
      [
        '--- original',
        '+++ changed',
        '@@ -1,2 +1,2 @@',
        ' a',
        '-b',
        '\\ No newline at end of file',
        '+c',
        '\\ No newline at end of file',
        ''
      ].join('\n')
    );
    expect(applyPatch('a\nb', patch)).toBe('a\nc');
  });

  it('follows the ignore options of the result', () => {
    const left = 'Alpha\n  beta\ngamma\n';
    const right = 'alpha\nbeta\ndelta\n';
    const patch = patchOf(left, right, {
      ignoreCase: true,
      ignoreWhitespace: true
    });
    expect(patch).toContain('-gamma\n+delta');
    expect(patch).not.toContain('-Alpha');
    expect(patch).not.toContain('-  beta');
    // Context keeps the original text, so the patch applies to the left side.
    expect(patch).toContain(' Alpha\n   beta\n');
    expect(applyPatch(left, patch)).toBe('Alpha\n  beta\ndelta\n');
  });

  it('normalizes Windows line breaks', () => {
    const patch = patchOf('a\r\nb\r\n', 'a\r\nc\r\n');
    expect(patch).not.toContain('\r');
    expect(patch).toContain('-b\n+c');
  });

  it('has no hunks for identical texts', () => {
    expect(patchOf('same\n', 'same\n')).toBe('--- original\n+++ changed\n');
  });
});
