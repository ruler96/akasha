export const httpFetch: typeof fetch = (input, init) => fetch(input, init);

export function pauseFor({ milliseconds }: { milliseconds: number }): Promise<void> {
  return new Promise((done) => setTimeout(done, milliseconds));
}
