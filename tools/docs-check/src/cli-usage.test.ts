import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, OutputTextKey, outputTextOf } from '@akasha/core';
import { cliUsageText } from './cli-usage';

describe('cli usage block', () => {
  it('is the English usage whatever locale the signed-in user has', () => {
    expect(cliUsageText()).toBe(outputTextOf({ key: OutputTextKey.UsageOverview, locale: DEFAULT_LOCALE }).text);
  });
});
