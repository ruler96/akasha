import { VerificationLocale } from './locale';

export enum VerificationLanguage {
  Portuguese = VerificationLocale.PortugueseBrazil,
  English = 'en',
}

export enum TranscriptionLanguage {
  Portuguese = 'pt',
  English = 'en',
}

export enum LanguageSource {
  Locale = 'locale',
  Fallback = 'fallback',
}

export enum LanguageFallbackReason {
  NoTextForLocale = 'no-text-for-locale',
}

export type OwnerLanguage = {
  verification: VerificationLanguage;
  transcription: TranscriptionLanguage;
  source: LanguageSource;
  reason: LanguageFallbackReason | null;
};

const OWNER_LANGUAGE_BY_LOCALE: Record<VerificationLocale, Omit<OwnerLanguage, 'source' | 'reason'>> = {
  [VerificationLocale.PortugueseBrazil]: {
    verification: VerificationLanguage.Portuguese,
    transcription: TranscriptionLanguage.Portuguese,
  },
  [VerificationLocale.AmericanEnglish]: {
    verification: VerificationLanguage.English,
    transcription: TranscriptionLanguage.English,
  },
};

const FALLBACK_OWNER_LANGUAGE = {
  verification: VerificationLanguage.English,
  transcription: TranscriptionLanguage.English,
};

export function ownerLanguageOf({ locale }: { locale: string }): OwnerLanguage {
  const matched = Object.values(VerificationLocale).find((candidate) => candidate === locale);
  if (matched === undefined) {
    return { ...FALLBACK_OWNER_LANGUAGE, source: LanguageSource.Fallback, reason: LanguageFallbackReason.NoTextForLocale };
  }
  return { ...OWNER_LANGUAGE_BY_LOCALE[matched], source: LanguageSource.Locale, reason: null };
}

export type OwnerLanguagePort = { current: () => Promise<OwnerLanguage> };
