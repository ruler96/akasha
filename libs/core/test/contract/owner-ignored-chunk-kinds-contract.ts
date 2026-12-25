import { expect, it } from 'vitest';
import { ChunkKind, DEFAULT_IGNORED_CHUNK_KINDS } from '../../src/chunk-kind';
import type { OwnerIgnoredChunkKinds } from '../../src/owner-ignored-chunk-kinds-port';

export function describeOwnerIgnoredChunkKindsContract({
  policyOf,
}: {
  policyOf: ({ ignoredKinds }: { ignoredKinds: ChunkKind[] }) => OwnerIgnoredChunkKinds;
}): void {
  it.each([[DEFAULT_IGNORED_CHUNK_KINDS], [[]], [[ChunkKind.Legal, ChunkKind.Financial]]])(
    'reports the kinds it holds exactly as given: %j',
    async (ignoredKinds) => {
      expect(await policyOf({ ignoredKinds }).current()).toEqual(ignoredKinds);
    },
  );
}
