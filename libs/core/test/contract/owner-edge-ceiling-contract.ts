import { describe, expect, it } from 'vitest';
import { Sensitivity } from '../../src/contract';
import type { OwnerEdgeCeiling } from '../../src/owner-edge-ceiling-port';

export function describeOwnerEdgeCeilingContract({
  ceilingOf,
}: {
  ceilingOf: ({ ceiling }: { ceiling: Sensitivity }) => OwnerEdgeCeiling;
}): void {
  describe('owner edge ceiling contract', () => {
    it.each(Object.values(Sensitivity))('reports the ceiling it holds: %s', async (ceiling) => {
      expect(await ceilingOf({ ceiling }).current()).toBe(ceiling);
    });
  });
}
