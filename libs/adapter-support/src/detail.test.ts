import { REDACTED_TEXT, SERVER_DETAIL_MAX_CHARACTERS } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { detailOf } from './detail';

describe('detail of a provider reply', () => {
  it('joins the text on one line', () => {
    expect(detailOf({ text: '  first\n\nsecond\tthird ' })).toBe('first second third');
  });

  it('redacts a bearer token', () => {
    const detail = detailOf({ text: 'rejected Bearer abc.def-123 for this call' });
    expect(detail).toContain(REDACTED_TEXT);
    expect(detail).not.toContain('abc.def-123');
  });

  it('keeps no more than the detail limit', () => {
    expect(detailOf({ text: 'x'.repeat(SERVER_DETAIL_MAX_CHARACTERS + 50) })).toHaveLength(SERVER_DETAIL_MAX_CHARACTERS);
  });
});
