import type { TimingSafeComparer } from '@akasha/core';

type TimingSafeSubtleCrypto = SubtleCrypto & { timingSafeEqual(left: BufferSource, right: BufferSource): boolean };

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
