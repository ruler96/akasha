import type { NewOwnerSettings } from './types/new-owner-settings.types';
import { DEFAULT_IGNORED_CHUNK_KINDS } from './chunk-kind';
import { DEFAULT_OWNER_EDGE_CEILING } from './owner-edge-ceiling';
import { DEFAULT_RELATIONSHIP_REVIEW } from './owner-relationship-review';

export function newOwnerSettingsOf(): NewOwnerSettings {
  return {
    edgeCeiling: DEFAULT_OWNER_EDGE_CEILING,
    relationshipReview: DEFAULT_RELATIONSHIP_REVIEW,
    ignoredChunkKinds: [...DEFAULT_IGNORED_CHUNK_KINDS],
  };
}
