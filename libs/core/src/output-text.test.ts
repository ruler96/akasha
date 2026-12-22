import { describe, expect, it } from 'vitest';
import { MEMORY_PROTOCOL } from './memory-protocol';
import { OutputFallbackReason, OutputTextKey, outputTextOf } from './output-text';

const ENGLISH_LOCALE = 'en-US';
const PORTUGUESE_LOCALE = 'pt-BR';

describe('the output text catalogue', () => {
  it('returns the English text, with no fallback reason, for a locale that has a catalogue', () => {
    expect(outputTextOf({ key: OutputTextKey.SignInHeading, locale: ENGLISH_LOCALE })).toEqual({
      text: 'Sign in with your passkey',
      usedLocale: ENGLISH_LOCALE,
      reason: null,
    });
  });

  it('returns the English text and records no-text-for-locale when the locale has no catalogue', () => {
    expect(outputTextOf({ key: OutputTextKey.SignInHeading, locale: PORTUGUESE_LOCALE })).toEqual({
      text: 'Sign in with your passkey',
      usedLocale: ENGLISH_LOCALE,
      reason: OutputFallbackReason.NoTextForLocale,
    });
  });

  it('never returns the protocol text, which models read and which stays English', () => {
    const everyText = Object.values(OutputTextKey).flatMap((key) => [
      outputTextOf({ key, locale: ENGLISH_LOCALE }).text,
      outputTextOf({ key, locale: PORTUGUESE_LOCALE }).text,
    ]);
    expect(everyText).not.toContain(MEMORY_PROTOCOL);
  });
});
