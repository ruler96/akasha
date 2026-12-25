export type FreePortFinder = {
  freePort: () => Promise<number>;
  freePorts: ({ count }: { count: number }) => Promise<number[]>;
};
