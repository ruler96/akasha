import {
  HANDOFF_COUNT_MISSING_MESSAGE,
  HANDOFF_INSERT_MISSING_MESSAGE,
  type HandoffRecord,
  type HandoffRepository,
  type HandoffListRecord,
  type HandoffPickupRecord,
} from '@akasha/core';
import {
  closeHandoffStatement,
  closedHandoffVisibleStatement,
  discardHandoffStatement,
  handoffPickupsStatement,
  handoffSummaryStatement,
  insertHandoffStatement,
  recordPickupStatements,
  supersedeHandoffsStatement,
  visibleHandoffStatement,
  visibleHandoffsStatement,
} from './handoff-statements';
import type { SqlDatabase } from './sql-database-port';
import { sqlWriteOperation } from './unit-of-work';

export function sqlHandoffRepository({ database }: { database: SqlDatabase }): HandoffRepository {
  return {
    supersedeOpenHandoffs: ({ boxId, title, at }) => database.run(supersedeHandoffsStatement({ boxId, title, at })),
    insertHandoff: async ({ handoff }) => {
      const inserted = await database.first<{ id: number }>(insertHandoffStatement(handoff));
      if (inserted === null) throw new Error(HANDOFF_INSERT_MISSING_MESSAGE);
      return inserted.id;
    },
    visibleHandoffs: ({ boxScope, beforeId, limit, since }) =>
      database.all<HandoffListRecord>(visibleHandoffsStatement({ boxScope, beforeId, limit, since })),
    visibleHandoff: ({ boxScope, handoffId, since }) =>
      database.first<HandoffRecord>(visibleHandoffStatement({ boxScope, handoffId, since })),
    openHandoffCount: async ({ boxScope, since }) => {
      const row = await database.first<{ open: number }>(handoffSummaryStatement({ boxScope, since }));
      if (row === null) throw new Error(HANDOFF_COUNT_MISSING_MESSAGE);
      return row.open;
    },
    recordPickupOperation: ({ handoffId, model, at, keep }) =>
      sqlWriteOperation({ statements: recordPickupStatements({ handoffId, model, at, keep }) }),
    pickups: ({ handoffId }) => database.all<HandoffPickupRecord>(handoffPickupsStatement({ handoffId })),
    closedHandoffVisible: async ({ boxScope, handoffId }) =>
      (await database.first<{ id: number }>(closedHandoffVisibleStatement({ boxScope, handoffId }))) !== null,
    discardHandoff: async ({ handoffId }) => {
      await database.run(discardHandoffStatement({ handoffId }));
    },
    closeOperation: ({ boxScope, handoffId, at }) =>
      sqlWriteOperation({ statements: [closeHandoffStatement({ boxScope, handoffId, at })] }),
  };
}
