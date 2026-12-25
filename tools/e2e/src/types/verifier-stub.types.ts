
export type VerifierStubRequest = { authorization: string | undefined; body: string };

export type VerifierStub = {
  url: string;
  requests: VerifierStubRequest[];
  script: ({ statuses }: { statuses: number[] }) => void;
  billInputTokens: ({ tokens }: { tokens: number }) => void;
  stop: () => Promise<void>;
};
