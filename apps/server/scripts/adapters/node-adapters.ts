import { createServer } from 'node:net';

export const httpFetch: typeof fetch = (input, init) => fetch(input, init);

export function processEnvironment(): NodeJS.ProcessEnv {
  return process.env;
}

export function waitMilliseconds({ milliseconds }: { milliseconds: number }): Promise<void> {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}

export function freePortOf(): Promise<number> {
  return new Promise((resolvePort, rejectPort) => {
    const probe = createServer();
    probe.once('error', rejectPort);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => {
        if (address === null || typeof address === 'string') return rejectPort(new Error('No free local port'));
        resolvePort(address.port);
      });
    });
  });
}

export function monotonicMilliseconds(): number {
  return performance.now();
}

export function abortAfterMilliseconds({ milliseconds }: { milliseconds: number }): AbortSignal {
  return AbortSignal.timeout(milliseconds);
}
