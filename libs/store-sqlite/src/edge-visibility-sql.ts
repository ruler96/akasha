import { ChunkKind, DATABASE_TRUE, placeholders, type SqlParameter } from '@akasha/core';

export function edgeVisibilitySql({ prefix, ignoredChunkKinds }: { prefix: string; ignoredChunkKinds: ChunkKind[] }): {
  sql: string;
  params: SqlParameter[];
} {
  const effectiveKind = `CASE WHEN o.injection_signal = ${DATABASE_TRUE} THEN '${ChunkKind.ManipulationAttempt}' ELSE o.kind END`;
  return {
    sql: ` AND (NOT EXISTS (SELECT 1 FROM edge_chunk_origins o WHERE o.edge_id = ${prefix}id)
      OR EXISTS (SELECT 1 FROM edge_chunk_origins o WHERE o.edge_id = ${prefix}id AND ${effectiveKind} NOT IN (${placeholders({ values: ignoredChunkKinds })})))`,
    params: ignoredChunkKinds,
  };
}
