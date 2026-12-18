import { describe, expect, it } from 'vitest';
import { TEXT_MAX_LENGTH } from './constants';
import { cutTextPartOf, textPartTitleOf } from './text-parts';

describe('cutTextPartOf', () => {
  it('waits for more text while the text fits and more is coming', () => {
    expect(cutTextPartOf({ text: 'abc\ndef', isLast: false })).toBeNull();
  });

  it('takes the whole text as the last part when it fits', () => {
    expect(cutTextPartOf({ text: 'abc\ndef', isLast: true })).toEqual({ part: 'abc\ndef', rest: '' });
  });

  it('cuts at the last line break within the limit and keeps the rest', () => {
    const head = 'a'.repeat(TEXT_MAX_LENGTH - 5);
    const tail = 'b'.repeat(100);
    expect(cutTextPartOf({ text: `${head}\n${tail}`, isLast: false })).toEqual({ part: head, rest: tail });
  });

  it('cuts at the limit when there is no line break within it', () => {
    const text = 'x'.repeat(TEXT_MAX_LENGTH + 10);
    expect(cutTextPartOf({ text, isLast: false })).toEqual({ part: 'x'.repeat(TEXT_MAX_LENGTH), rest: 'x'.repeat(10) });
  });

  it('never splits a surrogate pair at the limit', () => {
    const text = `${'z'.repeat(TEXT_MAX_LENGTH - 1)}😀${'z'.repeat(10)}`;
    expect(cutTextPartOf({ text, isLast: false })).toEqual({ part: 'z'.repeat(TEXT_MAX_LENGTH - 1), rest: `😀${'z'.repeat(10)}` });
  });

  it('never returns a part longer than the limit', () => {
    const text = 'y'.repeat(TEXT_MAX_LENGTH * 2 + 1);
    const cut = cutTextPartOf({ text, isLast: false });
    expect(cut?.part.length).toBeLessThanOrEqual(TEXT_MAX_LENGTH);
  });
});

describe('textPartTitleOf', () => {
  it('names the part and the count after the title', () => {
    expect(textPartTitleOf({ title: 'Relatório', index: 2, count: 5 })).toBe('Relatório (parte 2 de 5)');
  });
});
