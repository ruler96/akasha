import { ChunkKind, RelationshipReview, Sensitivity } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { OWNER_EDGE_CEILING_KEY, OWNER_IGNORED_CHUNK_KINDS_KEY, OWNER_RELATIONSHIP_REVIEW_KEY } from '../../src/constants';
import { storedOwnerSettingsWriterOf } from '../../src/adapters/owner-settings-writer-adapter';

function storageOf({ values }: { values: Map<string, unknown> }): DurableObjectStorage {
  return {
    put: async (key: string, value: unknown) => {
      values.set(key, value);
    },
  } as unknown as DurableObjectStorage;
}

describe('stored owner settings writer', () => {
  it('writes each setting under its own key', async () => {
    const values = new Map<string, unknown>();
    const writer = storedOwnerSettingsWriterOf({ storage: storageOf({ values }) });
    await writer.storeEdgeCeiling({ ceiling: Sensitivity.Intimate });
    await writer.storeRelationshipReview({ mode: RelationshipReview.AcceptAutomatically });
    await writer.storeIgnoredChunkKinds({ ignoredKinds: [ChunkKind.Code] });
    expect(Object.fromEntries(values)).toEqual({
      [OWNER_EDGE_CEILING_KEY]: Sensitivity.Intimate,
      [OWNER_RELATIONSHIP_REVIEW_KEY]: RelationshipReview.AcceptAutomatically,
      [OWNER_IGNORED_CHUNK_KINDS_KEY]: [ChunkKind.Code],
    });
  });
});
