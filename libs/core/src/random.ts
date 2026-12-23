export type Random = {
  uuid: () => string;
  fraction: () => number;
  bytes: ({ length }: { length: number }) => Uint8Array<ArrayBuffer>;
};
