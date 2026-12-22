import { DEFAULT_LOCALE } from './locale';

export enum OutputTextKey {
  SignInTitle = 'signInTitle',
  SignInHeading = 'signInHeading',
  AppNameLabel = 'appNameLabel',
  ClientIdLabel = 'clientIdLabel',
  ResourceLabel = 'resourceLabel',
  ReturnsTo = 'returnsTo',
}

export enum OutputFallbackReason {
  NoTextForLocale = 'no-text-for-locale',
}

export type OutputText = { text: string; usedLocale: string; reason: OutputFallbackReason | null };

type OutputTexts = Record<OutputTextKey, string>;

const ENGLISH_TEXTS: OutputTexts = {
  [OutputTextKey.SignInTitle]: 'Sign in to akasha',
  [OutputTextKey.SignInHeading]: 'Sign in with your passkey',
  [OutputTextKey.AppNameLabel]: 'App name',
  [OutputTextKey.ClientIdLabel]: 'Client ID',
  [OutputTextKey.ResourceLabel]: 'Resource',
  [OutputTextKey.ReturnsTo]: 'Returns to',
};

const TEXTS_BY_LOCALE: Record<string, OutputTexts | undefined> = { [DEFAULT_LOCALE]: ENGLISH_TEXTS };

export function outputTextOf({ key, locale }: { key: OutputTextKey; locale: string }): OutputText {
  const texts = TEXTS_BY_LOCALE[locale];
  if (texts !== undefined) return { text: texts[key], usedLocale: locale, reason: null };
  return { text: ENGLISH_TEXTS[key], usedLocale: DEFAULT_LOCALE, reason: OutputFallbackReason.NoTextForLocale };
}
