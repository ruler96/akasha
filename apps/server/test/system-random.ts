import type { Random } from '@akasha/core';

export const testRandom: Random = {
  uuid: () => crypto.randomUUID(),
  fraction: () => Math.random(),
  bytes: ({ length }) => crypto.getRandomValues(new Uint8Array(length)),
};
