import type { TimingSafeComparer } from '@akasha/core';
import type { TimingSafeSubtleCrypto } from './types/timing-safe-comparer-adapter.types';

export function systemTimingSafeComparer(): TimingSafeComparer {
  return {
    equal: ({ left, right }) => {
      const leftBytes = new TextEncoder().encode(left);
      const rightBytes = new TextEncoder().encode(right);
      if (leftBytes.byteLength !== rightBytes.byteLength) return false;
      return (crypto.subtle as TimingSafeSubtleCrypto).timingSafeEqual(leftBytes, rightBytes);
    },
  };
}
