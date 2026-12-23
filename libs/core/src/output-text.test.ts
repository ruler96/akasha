import { describe, expect, it } from 'vitest';
import { MEMORY_PROTOCOL } from './memory-protocol.prompt';
import { OutputFallbackReason, OutputTextKey, outputTextOf } from './output-text';

const ENGLISH_LOCALE = 'en-US';
const UNCATALOGUED_LOCALE = 'fr-FR';

describe('the output text catalogue', () => {
  it('returns the English text, with no fallback reason, for a locale that has a catalogue', () => {
    expect(outputTextOf({ key: OutputTextKey.SignInHeading, locale: ENGLISH_LOCALE })).toEqual({
      text: 'Sign in with your passkey',
      usedLocale: ENGLISH_LOCALE,
      reason: null,
    });
  });

  it('returns the Portuguese text, with no fallback reason, for pt-BR', () => {
    expect(outputTextOf({ key: OutputTextKey.SignInHeading, locale: 'pt-BR' })).toEqual({
      text: 'Entre com sua chave de acesso',
      usedLocale: 'pt-BR',
      reason: null,
    });
  });

  it('returns the English text and records no-text-for-locale when the locale has no catalogue', () => {
    expect(outputTextOf({ key: OutputTextKey.SignInHeading, locale: UNCATALOGUED_LOCALE })).toEqual({
      text: 'Sign in with your passkey',
      usedLocale: ENGLISH_LOCALE,
      reason: OutputFallbackReason.NoTextForLocale,
    });
  });

  it('never returns the protocol text, which models read and which stays English', () => {
    const everyText = Object.values(OutputTextKey).flatMap((key) => [
      outputTextOf({ key, locale: ENGLISH_LOCALE }).text,
      outputTextOf({ key, locale: UNCATALOGUED_LOCALE }).text,
    ]);
    expect(everyText).not.toContain(MEMORY_PROTOCOL);
  });
});
