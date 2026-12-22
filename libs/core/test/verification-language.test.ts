import { describe, expect, it } from 'vitest';
import { VerificationLanguage } from '../src/verification-language';

describe('verification language', () => {
  it('keeps the stored language tags', () => {
    expect(VerificationLanguage.Portuguese).toBe('pt-BR');
    expect(VerificationLanguage.English).toBe('en');
  });
});
