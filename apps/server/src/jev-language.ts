import { JevLanguage } from '@akasha/core';

export function jevLanguageOf({ value }: { value: string }): JevLanguage {
  const language = Object.values(JevLanguage).find((candidate) => candidate === value);
  if (language === undefined) throw new Error(`Invalid JEV_LANGUAGE: ${value}. Use one of: ${Object.values(JevLanguage).join(', ')}`);
  return language;
}
