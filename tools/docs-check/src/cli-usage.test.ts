import { describe, expect, it } from 'vitest';
import { OutputTextKey, outputTextOf } from '@akasha/core';
import { cliUsageText } from './cli-usage';
import { LOCALE } from './constants';

describe('cli usage block', () => {
  it('is the English usage whatever locale the signed-in user has', () => {
    expect(cliUsageText()).toBe(outputTextOf({ key: OutputTextKey.UsageOverview, locale: LOCALE }).text);
  });
});
