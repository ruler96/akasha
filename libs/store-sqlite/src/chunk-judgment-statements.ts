import {
  ChunkJudgmentStage,
  DATABASE_FALSE,
  DATABASE_TRUE,
  FactStatus,
  ReviewOrigin,
  type ChunkJudgment,
  type ChunkJudgmentKey,
  type EdgeOriginRequest,
  type EdgeOriginRetirementRequest,
} from '@akasha/core';
import type { SqlStatement } from './types/sql-database.types';
import { edgeEndpointsOperand } from './graph-statements';

export function insertChunkJudgmentStatement(judgment: ChunkJudgment): SqlStatement {
  return {
    sql: `INSERT OR IGNORE INTO edge_chunk_judgments (source_id, window_index, window_sha256, kind, injection_signal, stage, model, prompt_version, judged_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      judgment.sourceId,
      judgment.windowIndex,
      judgment.windowSha256,
      judgment.kind,
      judgment.injectionSignal ? DATABASE_TRUE : DATABASE_FALSE,
      judgment.stage,
      judgment.model,
      judgment.promptVersion,
      judgment.judgedAt,
    ],
  };
}

export function chunkJudgmentByKeyStatement(key: ChunkJudgmentKey): SqlStatement {
  return {
    sql: `SELECT source_id AS sourceId, window_index AS windowIndex, window_sha256 AS windowSha256, kind,
        injection_signal AS injectionSignal, stage, model, prompt_version AS promptVersion, judged_at AS judgedAt
      FROM edge_chunk_judgments WHERE source_id = ? AND window_index = ? AND window_sha256 = ? AND prompt_version = ? AND stage = ?`,
    params: [key.sourceId, key.windowIndex, key.windowSha256, key.promptVersion, key.stage],
  };
}

export function deleteChunkJudgmentStatement(key: ChunkJudgmentKey): SqlStatement {
  return {
    sql: 'DELETE FROM edge_chunk_judgments WHERE source_id = ? AND window_index = ? AND window_sha256 = ? AND prompt_version = ? AND stage = ?',
    params: [key.sourceId, key.windowIndex, key.windowSha256, key.promptVersion, key.stage],
  };
}

export function unoriginedFullKeysStatement({ sourceId, promptVersion }: { sourceId: string; promptVersion: string }): SqlStatement {
  return {
    sql: `SELECT j.source_id AS sourceId, j.window_index AS windowIndex, j.window_sha256 AS windowSha256,
        j.prompt_version AS promptVersion, j.stage AS stage
      FROM edge_chunk_judgments j
      WHERE j.source_id = ? AND j.prompt_version = ? AND j.stage = ?
        AND NOT EXISTS (SELECT 1 FROM edge_origins_unified o WHERE o.source_id = j.source_id
          AND o.window_index = j.window_index AND o.window_sha256 = j.window_sha256 AND o.prompt_version = j.prompt_version)`,
    params: [sourceId, promptVersion, ChunkJudgmentStage.Full],
  };
}

export function insertEdgeOriginStatements({
  edgeKey,
  sourceId,
  windowIndex,
  windowSha256,
  promptVersion,
}: EdgeOriginRequest): SqlStatement[] {
  const endpoints = edgeEndpointsOperand({ from: edgeKey.from, to: edgeKey.to, relation: edgeKey.relation });
  const edgeMatch = `(e.from_entity_id, e.to_entity_id) = (${endpoints.sql}) AND e.relation = ? AND e.valid_from = ?
    AND e.box_id = (SELECT s.box_id FROM sources s WHERE s.id = ?)`;
  const edgeParams = [...endpoints.params, edgeKey.relation, edgeKey.validFrom, sourceId];
  return [
    {
      sql: `DELETE FROM edge_origins_unified WHERE window_index IS NULL AND ? IS NOT NULL
        AND edge_id IN (SELECT e.id FROM edges_unified e WHERE ${edgeMatch})`,
      params: [windowIndex, ...edgeParams],
    },
    {
      sql: `INSERT INTO edge_origins_unified (edge_id, source_id, window_index, window_sha256, prompt_version)
        SELECT e.id, ?, ?, ?, ? FROM edges_unified e
        WHERE ${edgeMatch}
          AND NOT EXISTS (SELECT 1 FROM edge_origins_unified o WHERE o.edge_id = e.id AND o.source_id = ? AND o.window_index IS ? AND o.prompt_version IS ?)`,
      params: [sourceId, windowIndex, windowSha256, promptVersion, ...edgeParams, sourceId, windowIndex, promptVersion],
    },
  ];
}

export function retireOlderOriginsStatements({ sourceId, promptVersion }: EdgeOriginRetirementRequest): SqlStatement[] {
  return [
    {
      sql: `DELETE FROM edges_unified WHERE id IN (
          SELECT o.edge_id FROM edge_origins_unified o
          WHERE o.source_id = ? AND o.prompt_version IS NOT NULL AND o.prompt_version <> ?)
        AND (status = ? OR review_origin = ?)
        AND NOT EXISTS (SELECT 1 FROM edge_origins_unified k
          WHERE k.edge_id = edges_unified.id AND (k.source_id <> ? OR k.prompt_version IS NULL OR k.prompt_version = ?))`,
      params: [sourceId, promptVersion, FactStatus.Proposed, ReviewOrigin.Automatic, sourceId, promptVersion],
    },
    {
      sql: 'DELETE FROM edge_origins_unified WHERE source_id = ? AND prompt_version IS NOT NULL AND prompt_version <> ?',
      params: [sourceId, promptVersion],
    },
  ];
}

export function winningChunkJudgmentTalliesStatement(): SqlStatement {
  return {
    sql: `SELECT j.kind AS kind, j.injection_signal AS injectionSignal, COUNT(*) AS count
      FROM edge_chunk_judgments j
      WHERE j.id = (
        SELECT w.id FROM edge_chunk_judgments w
        WHERE w.source_id = j.source_id AND w.window_index = j.window_index AND w.window_sha256 = j.window_sha256
        ORDER BY w.stage = '${ChunkJudgmentStage.Full}' DESC
        LIMIT 1
      )
      GROUP BY j.kind, j.injection_signal`,
    params: [],
  };
}
