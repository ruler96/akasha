import { describe, expect, it } from 'vitest';
import { segmentsOf } from './segments';

describe('segmentsOf', () => {
  it('splits by line and keeps the span of each trimmed quote', () => {
    const text = 'first line\n  second line\n\nthird';
    const excerpts = segmentsOf({ text });
    expect(excerpts.map((excerpt) => excerpt.quote)).toEqual(['first line', 'second line', 'third']);
    excerpts.forEach((excerpt) => expect(text.slice(excerpt.spanStart, excerpt.spanEnd)).toBe(excerpt.quote));
  });

  it('ignores the WEBVTT header and timing lines', () => {
    const excerpts = segmentsOf({ text: 'WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello there' });
    expect(excerpts.map((excerpt) => excerpt.quote)).toEqual(['Hello there']);
  });
});
