import { describe, expect, it } from 'vitest';
import { TEXT_MAX_LENGTH } from './constants';
import { completeUtf8LengthOf, cutTextPartOf, sanitizeTextOf, sliceTextOf, takeTextPartsOf, textPartTitleOf } from './text-parts';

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

describe('takeTextPartsOf', () => {
  it('takes at most the count asked for and says how much text is left', () => {
    const text = 'w'.repeat(TEXT_MAX_LENGTH * 3 + 7);
    expect(takeTextPartsOf({ text, isLast: false, maxCount: 2 })).toEqual({
      parts: ['w'.repeat(TEXT_MAX_LENGTH), 'w'.repeat(TEXT_MAX_LENGTH)],
      restLength: TEXT_MAX_LENGTH + 7,
    });
  });
});

describe('completeUtf8LengthOf', () => {
  it('keeps a whole window when it ends on a character boundary', () => {
    expect(completeUtf8LengthOf({ bytes: new TextEncoder().encode('açaí') })).toBe(new TextEncoder().encode('açaí').length);
  });

  it('stops before a multi-byte character that the window cuts in half', () => {
    const bytes = new TextEncoder().encode('ab€');
    expect(completeUtf8LengthOf({ bytes: bytes.subarray(0, 4) })).toBe(2);
  });
});

describe('sliceTextOf', () => {
  it('keeps an emoji whole when the slice would cut its surrogate pair', () => {
    expect(sliceTextOf({ text: 'ab😀cd', length: 3 })).toBe('ab');
  });

  it('slices as plain text when the cut is between characters', () => {
    expect(sliceTextOf({ text: 'ab😀cd', length: 4 })).toBe('ab😀');
  });
});

describe('sanitizeTextOf', () => {
  it('strips the control characters and keeps tabs and line breaks', () => {
    expect(sanitizeTextOf({ text: 'a\u0000b\u0007c\td\ne' })).toBe('abc\td\ne');
  });

  it('replaces a lone surrogate with the replacement character', () => {
    expect(sanitizeTextOf({ text: 'a\uD83De\uDE00' })).toBe('a\uFFFDe\uFFFD');
  });

  it('keeps a whole emoji', () => {
    expect(sanitizeTextOf({ text: 'a😀' })).toBe('a😀');
  });
});
