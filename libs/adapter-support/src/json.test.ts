import { NOT_JSON_MESSAGE } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { parseJson } from './json';

describe('parsing a provider reply as JSON', () => {
  it('returns the parsed value', () => {
    expect(parseJson({ text: '{"answer":1}' })).toEqual({ answer: 1 });
  });

  it('throws the not-JSON message when the text is not JSON', () => {
    expect(() => parseJson({ text: '<html>maintenance</html>' })).toThrow(NOT_JSON_MESSAGE);
  });
});
