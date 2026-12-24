import { describe, expect, it } from 'vitest';
import { EnvVariable } from './constants';
import { openRouterKeyFromEnv } from './openrouter';

describe('openRouterKeyFromEnv', () => {
  it('reads the key with and without quotes', () => {
    expect(openRouterKeyFromEnv({ envContent: `OTHER=1\n${EnvVariable.OpenRouterApiKey}=sk-or-abc\n` })).toBe('sk-or-abc');
    expect(openRouterKeyFromEnv({ envContent: `${EnvVariable.OpenRouterApiKey}="sk-or-abc"` })).toBe('sk-or-abc');
  });

  it('fails when the key is missing or empty', () => {
    expect(() => openRouterKeyFromEnv({ envContent: 'OTHER=1' })).toThrow('missing');
    expect(() => openRouterKeyFromEnv({ envContent: `${EnvVariable.OpenRouterApiKey}=` })).toThrow('empty');
  });
});
