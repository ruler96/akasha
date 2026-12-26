import { type VerifierStubRequest } from './types/verifier-stub.types';

export type VerifierStub = {
  url: string;
  requests: VerifierStubRequest[];
  script: ({ statuses }: { statuses: number[] }) => void;
  billInputTokens: ({ tokens }: { tokens: number }) => void;
  stop: () => Promise<void>;
};
