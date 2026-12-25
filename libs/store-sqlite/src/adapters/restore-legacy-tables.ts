import { LIVE_LEGACY_TABLE_NAMES, type LegacyTableNames } from './unified-entities-migration-schema';

export const LEGACY_STAGING_TABLE_NAMES: LegacyTableNames = {
  entities: 'legacy_entities',
  entityAliases: 'legacy_entity_aliases',
  evidence: 'legacy_evidence',
  facts: 'legacy_facts',
  commitments: 'legacy_commitments',
  edges: 'legacy_edges',
  edgeOrigins: 'legacy_edge_origins',
  identityLinks: 'legacy_identity_links',
  sources: LIVE_LEGACY_TABLE_NAMES.sources,
  entityAliasId: 'id',
};
