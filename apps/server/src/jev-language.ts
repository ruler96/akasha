import { VerificationLanguage } from '@akasha/core';

export function jevLanguageOf({ value }: { value: string }): VerificationLanguage {
  const language = Object.values(VerificationLanguage).find((candidate) => candidate === value);
  if (language === undefined)
    throw new Error(`Invalid JEV_LANGUAGE: ${value}. Use one of: ${Object.values(VerificationLanguage).join(', ')}`);
  return language;
}
