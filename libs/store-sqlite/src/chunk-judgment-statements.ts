import {
  DATABASE_FALSE,
  DATABASE_TRUE,
  type ChunkJudgment,
  type ChunkJudgmentKey,
  type EdgeOriginRequest,
  type SqlStatement,
} from '@akasha/core';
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

export function insertEdgeOriginStatements({ edgeKey, sourceId, windowIndex, windowSha256 }: EdgeOriginRequest): SqlStatement[] {
  const endpoints = edgeEndpointsOperand({ from: edgeKey.from, to: edgeKey.to, relation: edgeKey.relation });
  const edgeMatch = `(e.from_entity_id, e.to_entity_id) = (${endpoints.sql}) AND e.relation = ? AND e.valid_from = ?`;
  const edgeParams = [...endpoints.params, edgeKey.relation, edgeKey.validFrom];
  return [
    {
      sql: `DELETE FROM edge_origins WHERE window_index IS NULL AND ? IS NOT NULL
        AND edge_id IN (SELECT e.id FROM edges e WHERE ${edgeMatch})`,
      params: [windowIndex, ...edgeParams],
    },
    {
      sql: `INSERT INTO edge_origins (edge_id, source_id, window_index, window_sha256)
        SELECT e.id, ?, ?, ? FROM edges e
        WHERE ${edgeMatch}
          AND NOT EXISTS (SELECT 1 FROM edge_origins o WHERE o.edge_id = e.id AND o.source_id = ? AND o.window_index IS ?)`,
      params: [sourceId, windowIndex, windowSha256, ...edgeParams, sourceId, windowIndex],
    },
  ];
}
