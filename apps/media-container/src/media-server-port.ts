export type MediaServer = {
  listen: ({ port }: { port: number }) => Promise<void>;
  close: () => Promise<void>;
};
