import { describe, expect, it } from 'vitest';
import {
  computeDiff,
  splitLines,
  type DiffLine,
  type DiffResult
} from './index';

/** Render unified lines as compact strings, for example "-2 b" or "+3 c". */
function unified(result: DiffResult): string[] {
  return result.lines.map((line) => {
    const text = line.segments.map((s) => s.text).join('');
    if (line.kind === 'removed') return `-${line.oldNumber} ${text}`;
    if (line.kind === 'added') return `+${line.newNumber} ${text}`;
    return ` ${line.oldNumber},${line.newNumber} ${text}`;
  });
}

/** Render inline highlights with brackets: "a [b] c". */
function marked(line: DiffLine | null | undefined): string {
  if (!line) return '(none)';
  return line.segments
    .map((s) => (s.changed ? `[${s.text}]` : s.text))
    .join('');
}

function textOf(line: DiffLine): string {
  return line.segments.map((s) => s.text).join('');
}

/** Invariants every result must satisfy, whatever the input. */
function checkInvariants(
  left: string,
  right: string,
  result: DiffResult
): void {
  const oldLines = splitLines(left);
  const newLines = splitLines(right);
  let nextOld = 1;
  let nextNew = 1;
  for (const line of result.lines) {
    expect(line.segments.length).toBeGreaterThan(0);
    for (let i = 1; i < line.segments.length; i++) {
      expect(line.segments[i]!.changed).not.toBe(line.segments[i - 1]!.changed);
    }
    if (line.kind !== 'added') {
      expect(line.oldNumber).toBe(nextOld++);
    } else {
      expect(line.oldNumber).toBeNull();
    }
    if (line.kind !== 'removed') {
      expect(line.newNumber).toBe(nextNew++);
      expect(textOf(line)).toBe(newLines[line.newNumber! - 1]);
    } else {
      expect(line.newNumber).toBeNull();
      expect(textOf(line)).toBe(oldLines[line.oldNumber! - 1]);
    }
  }
  expect(nextOld - 1).toBe(oldLines.length);
  expect(nextNew - 1).toBe(newLines.length);

  for (const row of result.rows) {
    expect(row.left ?? row.right).not.toBeNull();
    if (row.left) {
      expect(row.left.kind).not.toBe('added');
      expect(textOf(row.left)).toBe(oldLines[row.left.oldNumber! - 1]);
    }
    if (row.right) {
      expect(row.right.kind).not.toBe('removed');
      expect(textOf(row.right)).toBe(newLines[row.right.newNumber! - 1]);
    }
  }

  const count = (kind: DiffLine['kind']) =>
    result.lines.filter((l) => l.kind === kind).length;
  expect(result.stats).toEqual({
    added: count('added'),
    removed: count('removed'),
    unchanged: count('equal')
  });
  expect(result.identical).toBe(
    result.stats.added === 0 && result.stats.removed === 0
  );
}

function diff(left: string, right: string, options = {}): DiffResult {
  const result = computeDiff(left, right, options);
  checkInvariants(left, right, result);
  return result;
}

describe('splitLines', () => {
  it('treats a trailing newline as the end of the last line', () => {
    expect(splitLines('a\nb\n')).toEqual(['a', 'b']);
    expect(splitLines('a\nb')).toEqual(['a', 'b']);
  });

  it('keeps blank lines the text really has', () => {
    expect(splitLines('a\n\n')).toEqual(['a', '']);
    expect(splitLines('\n')).toEqual(['']);
    expect(splitLines('\n\nx')).toEqual(['', '', 'x']);
  });

  it('gives no lines for the empty string', () => {
    expect(splitLines('')).toEqual([]);
  });

  it('normalizes CRLF and CR line breaks', () => {
    expect(splitLines('a\r\nb\rc\r\n')).toEqual(['a', 'b', 'c']);
  });
});

describe('computeDiff basics', () => {
  it('handles two empty inputs', () => {
    const result = diff('', '');
    expect(result.lines).toEqual([]);
    expect(result.rows).toEqual([]);
    expect(result.stats).toEqual({ added: 0, removed: 0, unchanged: 0 });
    expect(result.identical).toBe(true);
  });

  it('reports identical texts as identical', () => {
    const result = diff('a\nb\nc', 'a\nb\nc');
    expect(result.identical).toBe(true);
    expect(result.stats).toEqual({ added: 0, removed: 0, unchanged: 3 });
    expect(result.rows.every((row) => row.left === row.right)).toBe(true);
  });

  it('shows a pure addition from empty', () => {
    const result = diff('', 'one\ntwo\n');
    expect(unified(result)).toEqual(['+1 one', '+2 two']);
    expect(result.rows).toEqual([
      { left: null, right: result.lines[0] },
      { left: null, right: result.lines[1] }
    ]);
    expect(result.identical).toBe(false);
  });

  it('shows a pure removal to empty', () => {
    const result = diff('one\ntwo', '');
    expect(unified(result)).toEqual(['-1 one', '-2 two']);
    expect(result.rows.map((r) => r.right)).toEqual([null, null]);
  });

  it('numbers lines correctly around insertions and deletions', () => {
    const result = diff('a\nb\nc\nd\ne', 'a\nc\nd\nx\ny\ne');
    expect(unified(result)).toEqual([
      ' 1,1 a',
      '-2 b',
      ' 3,2 c',
      ' 4,3 d',
      '+4 x',
      '+5 y',
      ' 5,6 e'
    ]);
    expect(result.stats).toEqual({ added: 2, removed: 1, unchanged: 4 });
  });

  it('puts every removed line before the added lines of a change block', () => {
    const result = diff('a\nb1\nb2\nc', 'a\nB1\nB2\nB3\nc');
    expect(unified(result).map((l) => l[0])).toEqual([
      ' ',
      '-',
      '-',
      '+',
      '+',
      '+',
      ' '
    ]);
  });

  it('pairs removed and added lines by position in split rows', () => {
    const result = diff('a\nold 1\nold 2\nz', 'a\nnew 1\nnew 2\nnew 3\nz');
    const rows = result.rows.map((row) => [
      row.left ? textOf(row.left) : null,
      row.right ? textOf(row.right) : null
    ]);
    expect(rows).toEqual([
      ['a', 'a'],
      ['old 1', 'new 1'],
      ['old 2', 'new 2'],
      [null, 'new 3'],
      ['z', 'z']
    ]);
  });

  it('aligns an edited line past a newly inserted line', () => {
    const left = 'start\nconst total = price * count;\nend';
    const right =
      'start\n// compute the total\nconst total = price * quantity;\nend';
    const result = diff(left, right);
    const rows = result.rows.map((row) => [
      marked(row.left),
      marked(row.right)
    ]);
    expect(rows).toEqual([
      ['start', 'start'],
      ['(none)', '// compute the total'],
      ['const total = price * [count];', 'const total = price * [quantity];'],
      ['end', 'end']
    ]);
  });

  it('aligns an edited line before a removed line', () => {
    const left = 'let a = 1;\nlet b = 2;\nremoved entirely here';
    const right = 'let a = 10;\nlet b = 20;';
    const result = diff(left, right);
    const rows = result.rows.map((row) => [
      marked(row.left),
      marked(row.right)
    ]);
    expect(rows).toEqual([
      ['let a = [1];', 'let a = [10];'],
      ['let b = [2];', 'let b = [20];'],
      ['removed entirely here', '(none)']
    ]);
  });

  it('fills the right side with null when more lines are removed than added', () => {
    const result = diff('x\n1\n2\n3', 'x\nA');
    expect(
      result.rows
        .slice(1)
        .map((r) => [r.left?.oldNumber, r.right?.newNumber ?? null])
    ).toEqual([
      [2, 2],
      [3, null],
      [4, null]
    ]);
  });
});

describe('line endings', () => {
  it('treats CRLF, CR and LF texts as identical', () => {
    expect(diff('a\r\nb\r\n', 'a\nb\n').identical).toBe(true);
    expect(diff('a\rb', 'a\nb').identical).toBe(true);
  });

  it('never leaves a carriage return in line text', () => {
    const result = diff('a\r\nb\r\n', 'a\r\nc\r\n');
    expect(unified(result)).toEqual([' 1,1 a', '-2 b', '+2 c']);
  });

  it('ignores a missing newline at the end of the text', () => {
    const result = diff('a\nb\n', 'a\nb');
    expect(result.identical).toBe(true);
    expect(result.lines).toHaveLength(2);
  });

  it('adds no phantom empty line when the last line changes', () => {
    const result = diff('a\nb\n', 'a\nc');
    expect(unified(result)).toEqual([' 1,1 a', '-2 b', '+2 c']);
  });

  it('reports a real extra blank line at the end', () => {
    const result = diff('a\n', 'a\n\n');
    expect(unified(result)).toEqual([' 1,1 a', '+2 ']);
  });
});

describe('inline highlights', () => {
  it('highlights the changed word in a modified line', () => {
    const result = diff('the quick brown fox', 'the quick red fox');
    const [row] = result.rows;
    expect(marked(row!.left)).toBe('the quick [brown] fox');
    expect(marked(row!.right)).toBe('the quick [red] fox');
  });

  it('folds whitespace between two changed words into one highlight', () => {
    const result = diff('keep alpha beta keep', 'keep gamma delta keep');
    expect(marked(result.rows[0]!.right)).toBe('keep [gamma delta] keep');
  });

  it('marks dissimilar lines without inline highlights', () => {
    const result = diff('completely different', 'nothing shared here at all');
    for (const line of result.lines) {
      expect(line.segments).toEqual([{ text: textOf(line), changed: false }]);
    }
  });

  it('leaves unpaired lines without inline highlights', () => {
    const result = diff('a', 'a\nadded line');
    expect(result.lines[1]!.segments).toEqual([
      { text: 'added line', changed: false }
    ]);
  });

  it('highlights changed punctuation and numbers', () => {
    const result = diff('const x = 1;', 'const x = 2;');
    expect(marked(result.rows[0]!.left)).toBe('const x = [1];');
    expect(marked(result.rows[0]!.right)).toBe('const x = [2];');
  });

  it('highlights a whitespace-only change when whitespace matters', () => {
    const result = diff('a  b', 'a b');
    expect(marked(result.rows[0]!.left)).toBe('a[  ]b');
    expect(marked(result.rows[0]!.right)).toBe('a[ ]b');
  });

  it('skips inline highlights for very long lines', () => {
    const long = 'word '.repeat(500);
    const result = diff(long + 'a', long + 'b');
    expect(
      result.lines.every(
        (l) => l.segments.length === 1 && !l.segments[0]!.changed
      )
    ).toBe(true);
  });

  it('keeps unicode and emoji intact', () => {
    const result = diff('naïve café 🚀 done', 'naïve café 🎉 done');
    expect(marked(result.rows[0]!.left)).toBe('naïve café [🚀] done');
    expect(marked(result.rows[0]!.right)).toBe('naïve café [🎉] done');
  });

  it('handles combining marks and CJK text', () => {
    const result = diff('é 日本語 テキスト', 'é 日本語 テスト');
    checkInvariants('é 日本語 テキスト', 'é 日本語 テスト', result);
    expect(result.stats).toEqual({ added: 1, removed: 1, unchanged: 0 });
  });
});

describe('ignoreWhitespace', () => {
  it('treats lines that differ only in whitespace as equal', () => {
    const left = 'function f() {\n  return 1;\n}';
    const right = 'function f()  {\n\treturn 1;   \n}';
    expect(diff(left, right).identical).toBe(false);
    const result = diff(left, right, { ignoreWhitespace: true });
    expect(result.identical).toBe(true);
    expect(result.stats).toEqual({ added: 0, removed: 0, unchanged: 3 });
  });

  it('shows equal lines with the right text in unified order', () => {
    const result = diff('  a', 'a', { ignoreWhitespace: true });
    expect(unified(result)).toEqual([' 1,1 a']);
  });

  it('keeps each side own text in split rows', () => {
    const result = diff('  a', 'a', { ignoreWhitespace: true });
    expect(textOf(result.rows[0]!.left!)).toBe('  a');
    expect(textOf(result.rows[0]!.right!)).toBe('a');
  });

  it('still reports real changes and does not highlight whitespace', () => {
    const result = diff('let  x = 1', 'let x = 2', { ignoreWhitespace: true });
    expect(result.stats).toEqual({ added: 1, removed: 1, unchanged: 0 });
    expect(marked(result.rows[0]!.left)).toBe('let  x = [1]');
    expect(marked(result.rows[0]!.right)).toBe('let x = [2]');
  });

  it('treats a whitespace-only line as equal to an empty line', () => {
    expect(
      diff('a\n   \nb', 'a\n\nb', { ignoreWhitespace: true }).identical
    ).toBe(true);
  });
});

describe('ignoreCase', () => {
  it('treats lines that differ only in case as equal', () => {
    expect(diff('Hello World', 'hello world').identical).toBe(false);
    const result = diff('Hello World', 'hello world', { ignoreCase: true });
    expect(result.identical).toBe(true);
    expect(unified(result)).toEqual([' 1,1 hello world']);
  });

  it('does not highlight case-only differences inside a changed line', () => {
    const result = diff('Hello World one', 'hello world two', {
      ignoreCase: true
    });
    expect(marked(result.rows[0]!.left)).toBe('Hello World [one]');
    expect(marked(result.rows[0]!.right)).toBe('hello world [two]');
  });

  it('combines with ignoreWhitespace', () => {
    const result = diff('  FOO bar', 'foo   BAR', {
      ignoreCase: true,
      ignoreWhitespace: true
    });
    expect(result.identical).toBe(true);
  });

  it('ignores unknown or non-boolean option values', () => {
    const result = computeDiff('A', 'a', { ignoreCase: 'yes' } as never);
    expect(result.identical).toBe(false);
  });
});

describe('invariants on generated inputs', () => {
  function rng(seed: number): () => number {
    return () => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed / 0x7fffffff;
    };
  }

  it('holds for random edits of random text', () => {
    const rand = rng(7);
    const words = [
      'alpha',
      'beta',
      'gamma',
      ' ',
      '  ',
      '\t',
      '{',
      '}',
      '🙂',
      'é',
      'X',
      ''
    ];
    const line = () =>
      Array.from(
        { length: Math.floor(rand() * 6) },
        () => words[Math.floor(rand() * words.length)]
      ).join(' ');
    for (let round = 0; round < 200; round++) {
      const left = Array.from({ length: Math.floor(rand() * 12) }, line);
      const right = left
        .filter(() => rand() > 0.2)
        .flatMap((l) =>
          rand() < 0.3 ? [line(), l] : rand() < 0.2 ? [l.toUpperCase()] : [l]
        );
      const eol = rand() < 0.5 ? '\n' : '\r\n';
      const trailing = rand() < 0.5 ? eol : '';
      const a = left.join(eol) + trailing;
      const b = right.join('\n');
      for (const options of [
        {},
        { ignoreWhitespace: true },
        { ignoreCase: true },
        { ignoreWhitespace: true, ignoreCase: true }
      ]) {
        diff(a, b, options);
      }
    }
  });
});
