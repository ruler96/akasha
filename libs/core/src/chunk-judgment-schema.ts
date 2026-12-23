import { ChunkKind } from './chunk-kind';
import { ChunkJudgmentStage } from './chunk-judgment';
import { sqlList } from './boxes-schema';

const CHUNK_KIND_VALUES = sqlList({ values: Object.values(ChunkKind) });
const CHUNK_JUDGMENT_STAGE_VALUES = sqlList({ values: Object.values(ChunkJudgmentStage) });

export const LEGACY_EDGE_ORIGINS_SQL = `INSERT INTO edge_chunk_origins (edge_id, source_id, window_index, kind, injection_signal)
  SELECT id, source_id, NULL, '${ChunkKind.Unjudged}', 0 FROM edges;`;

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

CREATE TABLE edge_chunk_origins (
  id INTEGER PRIMARY KEY,
  edge_id INTEGER NOT NULL REFERENCES edges (id),
  source_id TEXT NOT NULL REFERENCES sources (id),
  window_index INTEGER,
  kind TEXT NOT NULL CHECK (kind IN (${CHUNK_KIND_VALUES})),
  injection_signal INTEGER NOT NULL CHECK (injection_signal IN (0, 1)),
  UNIQUE (edge_id, source_id, window_index)
) STRICT;

CREATE INDEX edge_chunk_origins_by_edge ON edge_chunk_origins (edge_id);

${LEGACY_EDGE_ORIGINS_SQL}`;
