import {
  DATABASE_FALSE,
  DATABASE_TRUE,
  type ChunkJudgment,
  type ChunkJudgmentKey,
  type EdgeChunkOrigin,
  type SqlStatement,
} from '@akasha/core';

export function insertChunkJudgmentStatement(judgment: ChunkJudgment): SqlStatement {
  return {
    sql: `INSERT OR IGNORE INTO edge_chunk_judgments (source_id, window_index, window_sha256, kind, injection_signal, model, prompt_version, judged_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    params: [
      judgment.sourceId,
      judgment.windowIndex,
      judgment.windowSha256,
      judgment.kind,
      judgment.injectionSignal ? DATABASE_TRUE : DATABASE_FALSE,
      judgment.model,
      judgment.promptVersion,
      judgment.judgedAt,
    ],
  };
}

export function chunkJudgmentByKeyStatement(key: ChunkJudgmentKey): SqlStatement {
  return {
    sql: `SELECT source_id AS sourceId, window_index AS windowIndex, window_sha256 AS windowSha256, kind,
        injection_signal AS injectionSignal, model, prompt_version AS promptVersion, judged_at AS judgedAt
      FROM edge_chunk_judgments WHERE source_id = ? AND window_index = ? AND window_sha256 = ? AND prompt_version = ?`,
    params: [key.sourceId, key.windowIndex, key.windowSha256, key.promptVersion],
  };
}

export function insertEdgeChunkOriginStatement(origin: EdgeChunkOrigin): SqlStatement {
  return {
    sql: 'INSERT OR IGNORE INTO edge_chunk_origins (edge_id, source_id, window_index, kind, injection_signal) VALUES (?, ?, ?, ?, ?)',
    params: [origin.edgeId, origin.sourceId, origin.windowIndex, origin.kind, origin.injectionSignal ? DATABASE_TRUE : DATABASE_FALSE],
  };
}
