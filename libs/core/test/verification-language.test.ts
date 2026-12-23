import { describe, expect, it } from 'vitest';
import {
  LanguageFallbackReason,
  LanguageSource,
  TranscriptionLanguage,
  VerificationLanguage,
  ownerLanguageOf,
} from '../src/verification-language';

describe('ownerLanguageOf', () => {
  it('follows a locale with Jev texts and its transcription language', () => {
    expect(ownerLanguageOf({ locale: 'pt-BR' })).toEqual({
      verification: VerificationLanguage.Portuguese,
      transcription: TranscriptionLanguage.Portuguese,
      source: LanguageSource.Locale,
      reason: null,
    });
    expect(ownerLanguageOf({ locale: 'en-US' })).toEqual({
      verification: VerificationLanguage.English,
      transcription: TranscriptionLanguage.English,
      source: LanguageSource.Locale,
      reason: null,
    });
  });

  it('falls back to English and names the reason for a locale with no Jev texts', () => {
    expect(ownerLanguageOf({ locale: 'fr-FR' })).toEqual({
      verification: VerificationLanguage.English,
      transcription: TranscriptionLanguage.English,
      source: LanguageSource.Fallback,
      reason: LanguageFallbackReason.NoTextForLocale,
    });
  });
});
