import { type ModelStubRequest, type ModelStubAnswer, type ModelStubChunkAnswer } from './types/model-stub.types';

export type ModelStub = {
  baseUrl: string;
  requests: ModelStubRequest[];
  answer: (answer: ModelStubAnswer) => void;
  refuseNextChunks: ({ count }: { count: number }) => void;
  respondTo: ({ marker, answer }: { marker: string; answer: ModelStubChunkAnswer }) => void;
  stop: () => Promise<void>;
};
