import type { ChunkJudgment, ChunkJudgmentKey, ChunkJudgmentRepository, EdgeOriginRepository, SqlDatabase } from '@akasha/core';
import { DATABASE_TRUE } from '@akasha/core';
import { chunkJudgmentByKeyStatement, insertChunkJudgmentStatement, insertEdgeOriginStatements } from './chunk-judgment-statements';
import { sqlWriteOperation } from './unit-of-work';

type ChunkJudgmentRow = Omit<ChunkJudgment, 'injectionSignal'> & { injectionSignal: number };

export function sqlChunkJudgmentRepository({ database }: { database: SqlDatabase }): ChunkJudgmentRepository {
  return {
    find: async (key: ChunkJudgmentKey) => {
      const row = await database.first<ChunkJudgmentRow>(chunkJudgmentByKeyStatement(key));
      if (row === null) return null;
      return { ...row, injectionSignal: row.injectionSignal === DATABASE_TRUE };
    },
    saveOperation: (judgment: ChunkJudgment) => sqlWriteOperation({ statements: [insertChunkJudgmentStatement(judgment)] }),
  };
}

export function sqlEdgeOriginRepository(): EdgeOriginRepository {
  return {
    originOperation: (request) => sqlWriteOperation({ statements: insertEdgeOriginStatements(request) }),
  };
}
