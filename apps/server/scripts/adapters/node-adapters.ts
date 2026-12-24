export const httpFetch: typeof fetch = (input, init) => fetch(input, init);

export function processEnvironment(): NodeJS.ProcessEnv {
  return process.env;
}

export function waitMilliseconds({ milliseconds }: { milliseconds: number }): Promise<void> {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}

export function monotonicMilliseconds(): number {
  return performance.now();
}

export function abortAfterMilliseconds({ milliseconds }: { milliseconds: number }): AbortSignal {
  return AbortSignal.timeout(milliseconds);
}
