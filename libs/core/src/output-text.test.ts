import { describe, expect, it } from 'vitest';
import { MEMORY_PROTOCOL } from './memory-protocol.prompt';
import { OutputFallbackReason, OutputTextKey, outputTemplateOf, outputTextOf } from './output-text';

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

  it('fills the named values of a template in English and in Portuguese', () => {
    expect(
      outputTemplateOf({ key: OutputTextKey.VerifyDone, locale: ENGLISH_LOCALE, values: { verified: 2, sources: 3, unavailable: 1 } }),
    ).toEqual({
      text: 'verified 2 of 3 sources, 1 unavailable and left for the next run',
      usedLocale: ENGLISH_LOCALE,
      reason: null,
    });
    expect(
      outputTemplateOf({ key: OutputTextKey.VerifyDone, locale: 'pt-BR', values: { verified: 2, sources: 3, unavailable: 1 } }),
    ).toEqual({
      text: 'verificadas 2 de 3 fontes, 1 indisponíveis e deixadas para a próxima execução',
      usedLocale: 'pt-BR',
      reason: null,
    });
  });

  it('records no-text-for-locale on a template for a locale with no catalogue, filled in English', () => {
    expect(outputTemplateOf({ key: OutputTextKey.MoveSummary, locale: 'fr-FR', values: { moved: 1, unchanged: 0, failed: 0 } })).toEqual({
      text: 'moved 1, 0 already in the box, 0 failed',
      usedLocale: ENGLISH_LOCALE,
      reason: OutputFallbackReason.NoTextForLocale,
    });
  });

  it('throws when a template value is missing, instead of printing undefined', () => {
    expect(() => outputTemplateOf({ key: OutputTextKey.MoveSummary, locale: ENGLISH_LOCALE, values: { moved: 1 } })).toThrow(
      'The output text has no value for {unchanged}',
    );
  });
});
