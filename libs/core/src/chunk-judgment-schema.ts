import { ChunkKind } from './chunk-kind';
import { ChunkJudgmentStage } from './chunk-judgment';
import { sqlList } from './boxes-schema';
import { DATABASE_FALSE } from './constants';

const CHUNK_KIND_VALUES = sqlList({ values: Object.values(ChunkKind) });
const CHUNK_JUDGMENT_STAGE_VALUES = sqlList({ values: Object.values(ChunkJudgmentStage) });

const STAGE_FIRST_JUDGMENT_ORDER = `w.stage = '${ChunkJudgmentStage.Full}' DESC`;
const LATEST_JUDGMENT_ORDER = `w.judged_at DESC, w.stage = '${ChunkJudgmentStage.Full}' DESC`;

export function edgeOriginKindsViewSql({
  origins,
  judgmentOrder = STAGE_FIRST_JUDGMENT_ORDER,
}: {
  origins: string;
  judgmentOrder?: string;
}): string {
  return `CREATE VIEW edge_origin_kinds AS
  SELECT o.id AS origin_id, o.edge_id AS edge_id,
    COALESCE(j.kind, '${ChunkKind.Unjudged}') AS kind,
    COALESCE(j.injection_signal, ${DATABASE_FALSE}) AS injection_signal
  FROM ${origins} o
  LEFT JOIN edge_chunk_judgments j ON j.id = (
    SELECT w.id FROM edge_chunk_judgments w
    WHERE w.source_id = o.source_id AND w.window_index = o.window_index AND w.window_sha256 = o.window_sha256
    ORDER BY ${judgmentOrder}
    LIMIT 1
  );`;
}

export const LATEST_JUDGMENT_EDGE_ORIGIN_KINDS_SQL = `DROP VIEW edge_origin_kinds;
${edgeOriginKindsViewSql({ origins: 'edge_origins_unified', judgmentOrder: LATEST_JUDGMENT_ORDER })}`;

export const EDGE_ORIGIN_PROMPT_VERSION_SQL = `ALTER TABLE edge_origins_unified ADD COLUMN prompt_version TEXT;
UPDATE edge_origins_unified SET prompt_version = (
  SELECT j.prompt_version FROM edge_chunk_judgments j
  WHERE j.source_id = edge_origins_unified.source_id AND j.window_index = edge_origins_unified.window_index
    AND j.window_sha256 = edge_origins_unified.window_sha256
  ORDER BY j.judged_at ASC, j.prompt_version ASC
  LIMIT 1
) WHERE window_index IS NOT NULL;
CREATE TABLE edge_origin_version_guard (origin_without_version TEXT NOT NULL);
INSERT INTO edge_origin_version_guard (origin_without_version)
  SELECT NULL FROM edge_origins_unified WHERE window_index IS NOT NULL AND prompt_version IS NULL LIMIT 1;
DROP TABLE edge_origin_version_guard;`;

export const LEGACY_EDGE_ORIGINS_SQL = `INSERT INTO edge_origins (edge_id, source_id, window_index, window_sha256)
  SELECT id, source_id, NULL, NULL FROM edges;`;

export const CHUNK_JUDGMENT_SCHEMA_SQL = `CREATE TABLE edge_chunk_judgments (
  id INTEGER PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES sources (id),
  window_index INTEGER NOT NULL CHECK (window_index >= 0),
  window_sha256 TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN (${CHUNK_KIND_VALUES})),
  injection_signal INTEGER NOT NULL CHECK (injection_signal IN (0, 1)),
  stage TEXT NOT NULL CHECK (stage IN (${CHUNK_JUDGMENT_STAGE_VALUES})),
  model TEXT NOT NULL,
  prompt_version TEXT NOT NULL,
  judged_at TEXT NOT NULL,
  UNIQUE (source_id, window_index, window_sha256, prompt_version, stage)
) STRICT;

CREATE TABLE edge_origins (
  id INTEGER PRIMARY KEY,
  edge_id INTEGER NOT NULL REFERENCES edges (id),
  source_id TEXT NOT NULL REFERENCES sources (id),
  window_index INTEGER CHECK (window_index >= 0),
  window_sha256 TEXT
) STRICT;

CREATE INDEX edge_origins_by_edge ON edge_origins (edge_id);

${edgeOriginKindsViewSql({ origins: 'edge_origins' })}

${LEGACY_EDGE_ORIGINS_SQL}`;
