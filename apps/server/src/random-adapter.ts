import type { Random } from '@akasha/core';

export function systemRandom(): Random {
  return {
    uuid: () => crypto.randomUUID(),
    fraction: () => Math.random(),
    bytes: ({ length }) => crypto.getRandomValues(new Uint8Array(length)),
  };
}
