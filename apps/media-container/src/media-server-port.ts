export type MediaServer = {
  listen: ({ port }: { port: number }) => Promise<number>;
  close: () => Promise<void>;
};
