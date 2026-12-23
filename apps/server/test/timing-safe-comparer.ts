import type { TimingSafeComparer } from '@akasha/core';

export const testTimingSafeComparer: TimingSafeComparer = { equal: ({ left, right }) => left === right };
