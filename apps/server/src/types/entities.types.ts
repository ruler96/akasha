import type { WriteOperation, EntityTarget } from '@akasha/core';

export type EnsuredEntities = { operations: WriteOperation[]; targets: Map<string, EntityTarget> };
