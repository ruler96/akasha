import { describe, expect, it } from 'vitest';
import { ChunkKind, DEFAULT_IGNORED_CHUNK_KINDS } from '../src/chunk-kind';
import { constantOwnerIgnoredChunkKindsOf } from '../src/owner-ignored-chunk-kinds';

describe('owner ignored chunk kinds contract', () => {
  it('reports the kinds it holds, including the explicit default and an empty policy', async () => {
    expect(await constantOwnerIgnoredChunkKindsOf({ ignoredKinds: DEFAULT_IGNORED_CHUNK_KINDS }).current()).toEqual(
      DEFAULT_IGNORED_CHUNK_KINDS,
    );
    expect(await constantOwnerIgnoredChunkKindsOf({ ignoredKinds: [] }).current()).toEqual([]);
    expect(await constantOwnerIgnoredChunkKindsOf({ ignoredKinds: [ChunkKind.Legal] }).current()).toEqual([ChunkKind.Legal]);
  });
});
