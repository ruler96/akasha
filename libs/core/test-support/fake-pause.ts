export function fakePause({ signal }: { milliseconds: number; signal: AbortSignal }): Promise<void> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return Promise.resolve();
}

export function pendingPause({ signal }: { milliseconds: number; signal: AbortSignal }): Promise<void> {
  return new Promise((_, reject) => {
    if (signal.aborted) reject(signal.reason);
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}
