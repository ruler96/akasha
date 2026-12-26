import type { ChunkKind } from '@akasha/core';
import type { ModelSchemaName } from '../model-stub';

export type ModelStubRequest = { authorization: string | undefined; body: string; schemaName: ModelSchemaName };

export type ModelStubAnswer = { edges: unknown[]; kind: ChunkKind };

export type ModelStubChunkAnswer = ModelStubAnswer | null;
