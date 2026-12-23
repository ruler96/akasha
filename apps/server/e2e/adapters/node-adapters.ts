export function httpFetchOf(): typeof fetch {
  return (input, init) => fetch(input, init);
}

export function pauseFor({ milliseconds }: { milliseconds: number }): Promise<void> {
  return new Promise((done) => setTimeout(done, milliseconds));
}
