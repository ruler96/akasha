import { ChunkKind, DATABASE_TRUE, placeholders, type SqlParameter } from '@akasha/core';

export function edgeVisibilitySql({ prefix, ignoredChunkKinds }: { prefix: string; ignoredChunkKinds: ChunkKind[] }): {
  sql: string;
  params: SqlParameter[];
} {
  const ignored = placeholders({ values: ignoredChunkKinds });
  const visibleOrigin = `k.kind NOT IN (${ignored}) AND (k.injection_signal <> ${DATABASE_TRUE} OR '${ChunkKind.ManipulationAttempt}' NOT IN (${ignored}))`;
  return {
    sql: ` AND (NOT EXISTS (SELECT 1 FROM edge_origins_unified o WHERE o.edge_id = ${prefix}id)
      OR EXISTS (SELECT 1 FROM edge_origin_kinds k WHERE k.edge_id = ${prefix}id AND ${visibleOrigin}))`,
    params: [...ignoredChunkKinds, ...ignoredChunkKinds],
  };
}
