import { sqlList } from './boxes-schema';
import { SplitPhase } from './media-split-statements';

export const MEDIA_SPLIT_SCHEMA_SQL = `ALTER TABLE sources ADD COLUMN part_of_source_id TEXT REFERENCES sources (id);
ALTER TABLE sources ADD COLUMN part_index INTEGER;
CREATE INDEX sources_by_part_of ON sources (part_of_source_id);

CREATE TABLE media_split_progress (
  source_id TEXT NOT NULL REFERENCES sources (id),
  sha256 TEXT NOT NULL,
  phase TEXT NOT NULL CHECK (phase IN (${sqlList({ values: Object.values(SplitPhase) })})),
  byte_offset INTEGER NOT NULL,
  parts_done INTEGER NOT NULL,
  part_count INTEGER,
  held_reason TEXT,
  duplicate_count INTEGER NOT NULL,
  characters INTEGER NOT NULL,
  PRIMARY KEY (source_id, sha256)
);`;
