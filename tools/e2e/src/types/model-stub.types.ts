import type { ChunkKind } from '@akasha/core';
import type { ModelSchemaName } from '../model-stub';

export type ModelStubRequest = { authorization: string | undefined; body: string; schemaName: ModelSchemaName };

export type ModelStubAnswer = { edges: unknown[]; kind: ChunkKind };

export type ModelStubChunkAnswer = ModelStubAnswer | null;

export type ModelStub = {
  baseUrl: string;
  requests: ModelStubRequest[];
  answer: (answer: ModelStubAnswer) => void;
  refuseNextChunks: ({ count }: { count: number }) => void;
  respondTo: ({ marker, answer }: { marker: string; answer: ModelStubChunkAnswer }) => void;
  stop: () => Promise<void>;
};
