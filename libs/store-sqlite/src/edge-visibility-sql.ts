import { ChunkKind, DATABASE_TRUE, placeholders, type SqlParameter } from '@akasha/core';

export function edgeVisibilitySql({ prefix, ignoredChunkKinds }: { prefix: string; ignoredChunkKinds: ChunkKind[] }): {
  sql: string;
  params: SqlParameter[];
} {
  const ignored = placeholders({ values: ignoredChunkKinds });
  const visibleOrigin = `k.kind NOT IN (${ignored}) AND (k.injection_signal <> ${DATABASE_TRUE} OR '${ChunkKind.ManipulationAttempt}' NOT IN (${ignored}))`;
  const sameBoxSource = `JOIN sources s ON s.id = o.source_id WHERE o.edge_id = ${prefix}id AND s.box_id = ${prefix}box_id`;
  return {
    sql: ` AND (NOT EXISTS (SELECT 1 FROM edge_origins o ${sameBoxSource})
      OR EXISTS (SELECT 1 FROM edge_origin_kinds k JOIN edge_origins o ON o.id = k.origin_id JOIN sources s ON s.id = o.source_id
        WHERE k.edge_id = ${prefix}id AND s.box_id = ${prefix}box_id AND ${visibleOrigin}))`,
    params: [...ignoredChunkKinds, ...ignoredChunkKinds],
  };
}
