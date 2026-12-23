import { ChunkKind } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { OWNER_IGNORED_CHUNK_KINDS_KEY, OWNER_IGNORED_CHUNK_KINDS_UNKNOWN_MESSAGE } from '../../src/constants';
import { storedOwnerIgnoredChunkKindsOf } from '../../src/adapters/owner-ignored-chunk-kinds-adapter';
import { describeOwnerIgnoredChunkKindsContract } from '../../../../libs/core/test/contract/owner-ignored-chunk-kinds-contract';

function storageOf({ values }: { values: Map<string, unknown> }): DurableObjectStorage {
  return { get: async (key: string) => values.get(key) } as unknown as DurableObjectStorage;
}

describeOwnerIgnoredChunkKindsContract({
  policyOf: ({ ignoredKinds }) =>
    storedOwnerIgnoredChunkKindsOf({ storage: storageOf({ values: new Map([[OWNER_IGNORED_CHUNK_KINDS_KEY, ignoredKinds]]) }) }),
});

describe('stored owner ignored chunk kinds', () => {
  it('refuses to answer before the owner policy is stored', async () => {
    await expect(storedOwnerIgnoredChunkKindsOf({ storage: storageOf({ values: new Map() }) }).current()).rejects.toThrow(
      OWNER_IGNORED_CHUNK_KINDS_UNKNOWN_MESSAGE,
    );
  });

  it('reports the stored kinds to the read path', async () => {
    const policy = storedOwnerIgnoredChunkKindsOf({
      storage: storageOf({ values: new Map([[OWNER_IGNORED_CHUNK_KINDS_KEY, [ChunkKind.Code]]]) }),
    });
    expect(await policy.current()).toEqual([ChunkKind.Code]);
  });
});
