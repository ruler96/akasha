export type MediaServer = {
  listen: ({ host, port }: { host: string; port: number }) => Promise<number>;
  close: () => Promise<void>;
};
