import { JevLanguage } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { jevLanguageOf } from '../src/jev-language';

describe('jevLanguageOf', () => {
  it('accepts every Jev language', () => {
    Object.values(JevLanguage).forEach((language) => expect(jevLanguageOf({ value: language })).toBe(language));
  });

  it('refuses any other value', () => {
    expect(() => jevLanguageOf({ value: 'fr' })).toThrow('Invalid JEV_LANGUAGE');
  });
});
