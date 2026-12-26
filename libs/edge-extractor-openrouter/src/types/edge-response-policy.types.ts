import type { acceptedEdgesOf, firstFieldOf } from '@akasha/core';

export type EdgeResponsePolicy = {
  acceptedEdgesOf: typeof acceptedEdgesOf;
  firstFieldOf: typeof firstFieldOf;
};
