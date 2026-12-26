export type MediaTransferPolicy = {
  timeoutMillisecondsOf: ({ bytes }: { bytes: number }) => number;
  refusalOf: ({ status }: { status: number }) => Error | null;
};
