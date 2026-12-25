import type { VerificationLanguage, TranscriptionLanguage, LanguageSource, LanguageFallbackReason } from '../verification-language';

export type OwnerLanguage = {
  verification: VerificationLanguage;
  transcription: TranscriptionLanguage;
  source: LanguageSource;
  reason: LanguageFallbackReason | null;
};
