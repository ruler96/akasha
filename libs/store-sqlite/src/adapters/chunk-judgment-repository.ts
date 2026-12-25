import type {
  ChunkJudgment,
  ChunkJudgmentKey,
  ChunkJudgmentRepository,
  ChunkJudgmentTally,
  EdgeOriginRepository,
  SqlDatabase,
} from '@akasha/core';
import { DATABASE_TRUE } from '@akasha/core';
import {
  chunkJudgmentByKeyStatement,
  deleteChunkJudgmentStatement,
  insertChunkJudgmentStatement,
  insertEdgeOriginStatements,
  retireOlderOriginsStatements,
  unoriginedFullKeysStatement,
  winningChunkJudgmentTalliesStatement,
} from './chunk-judgment-statements';
import { sqlWriteOperation } from './unit-of-work';

type ChunkJudgmentRow = Omit<ChunkJudgment, 'injectionSignal'> & { injectionSignal: number };

type ChunkJudgmentTallyRow = Omit<ChunkJudgmentTally, 'injectionSignal'> & { injectionSignal: number };

export function sqlChunkJudgmentRepository({ database }: { database: SqlDatabase }): ChunkJudgmentRepository {
  return {
    find: async (key: ChunkJudgmentKey) => {
      const row = await database.first<ChunkJudgmentRow>(chunkJudgmentByKeyStatement(key));
      if (row === null) return null;
      return { ...row, injectionSignal: row.injectionSignal === DATABASE_TRUE };
    },
    saveOperation: (judgment: ChunkJudgment) => sqlWriteOperation({ statements: [insertChunkJudgmentStatement(judgment)] }),
    countWinningByKind: async () => {
      const rows = await database.all<ChunkJudgmentTallyRow>(winningChunkJudgmentTalliesStatement());
      return rows.map((row) => ({ ...row, injectionSignal: row.injectionSignal === DATABASE_TRUE }));
    },
    unoriginedFullKeys: ({ sourceId, promptVersion }) =>
      database.all<ChunkJudgmentKey>(unoriginedFullKeysStatement({ sourceId, promptVersion })),
    deleteOperation: (key) => sqlWriteOperation({ statements: [deleteChunkJudgmentStatement(key)] }),
  };
}

export function sqlEdgeOriginRepository(): EdgeOriginRepository {
  return {
    originOperation: (request) => sqlWriteOperation({ statements: insertEdgeOriginStatements(request) }),
    retireOlderOriginsOperation: (request) => sqlWriteOperation({ statements: retireOlderOriginsStatements(request) }),
  };
}
