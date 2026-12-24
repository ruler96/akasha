import { EnvVariable } from './constants';
import { keyFromEnv, loadKeyFromEnv } from './env';

export function openRouterKeyFromEnv({ envContent }: { envContent: string }): string {
  return keyFromEnv({ envContent, variable: EnvVariable.OpenRouterApiKey });
}

export function loadOpenRouterKey(): string {
  return loadKeyFromEnv({ variable: EnvVariable.OpenRouterApiKey });
}

export function durationRecordingFetcherOf({ fetcher, durations }: { fetcher: typeof fetch; durations: number[] }): typeof fetch {
  return async (input, init) => {
    const startedAt = performance.now();
    const response = await fetcher(input, init);
    durations.push(performance.now() - startedAt);
    return response;
  };
}
