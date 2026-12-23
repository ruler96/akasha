import { describe, expect, it } from 'vitest';
import { storedOwnerEdgeCeilingOf } from '../src/owner-edge-ceiling-adapter';
import { OWNER_EDGE_CEILING_KEY, OWNER_EDGE_CEILING_UNKNOWN_MESSAGE } from '../src/constants';
import { describeOwnerEdgeCeilingContract } from '../../../libs/core/test/contract/owner-edge-ceiling-contract';

function storageOf({ values }: { values: Map<string, unknown> }): DurableObjectStorage {
  return { get: async (key: string) => values.get(key) } as unknown as DurableObjectStorage;
}

describeOwnerEdgeCeilingContract({
  ceilingOf: ({ ceiling }) => storedOwnerEdgeCeilingOf({ storage: storageOf({ values: new Map([[OWNER_EDGE_CEILING_KEY, ceiling]]) }) }),
});

describe('stored owner edge ceiling', () => {
  it('refuses to answer before the owner ceiling is stored', async () => {
    await expect(storedOwnerEdgeCeilingOf({ storage: storageOf({ values: new Map() }) }).current()).rejects.toThrow(
      OWNER_EDGE_CEILING_UNKNOWN_MESSAGE,
    );
  });
});
