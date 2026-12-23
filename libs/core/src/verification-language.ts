import { JevTextLocale } from './locale';

export enum VerificationLanguage {
  Portuguese = 'pt-BR',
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

const OWNER_LANGUAGE_BY_LOCALE: Record<JevTextLocale, Omit<OwnerLanguage, 'source' | 'reason'>> = {
  [JevTextLocale.PortugueseBrazil]: {
    verification: VerificationLanguage.Portuguese,
    transcription: TranscriptionLanguage.Portuguese,
  },
  [JevTextLocale.AmericanEnglish]: {
    verification: VerificationLanguage.English,
    transcription: TranscriptionLanguage.English,
  },
};

const FALLBACK_OWNER_LANGUAGE = {
  verification: VerificationLanguage.English,
  transcription: TranscriptionLanguage.English,
};

export function ownerLanguageOf({ locale }: { locale: string }): OwnerLanguage {
  const matched = Object.values(JevTextLocale).find((candidate) => candidate === locale);
  if (matched === undefined) {
    return { ...FALLBACK_OWNER_LANGUAGE, source: LanguageSource.Fallback, reason: LanguageFallbackReason.NoTextForLocale };
  }
  return { ...OWNER_LANGUAGE_BY_LOCALE[matched], source: LanguageSource.Locale, reason: null };
}

export type OwnerLanguagePort = { current: () => Promise<OwnerLanguage> };
