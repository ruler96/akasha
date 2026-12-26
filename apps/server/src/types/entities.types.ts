import { type MergeCandidateMatch, type EntityTarget, type UnifiedEntityName, type WriteOperation } from '@akasha/core';

export type NameDecision = { entity: UnifiedEntityName | null; mergeCandidates: MergeCandidateMatch[] };

export type EnsuredEntities = { operations: WriteOperation[]; targets: Map<string, EntityTarget> };
