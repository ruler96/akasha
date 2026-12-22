import {
  auditStatement,
  HANDOFF_COUNT_MISSING_MESSAGE,
  HANDOFF_INSERT_MISSING_MESSAGE,
  type HandoffRecord,
  type HandoffRepository,
  type HandoffListRecord,
  type HandoffPickupRecord,
  type SqlDatabase,
} from '@akasha/core';
import {
  closeHandoffStatement,
  handoffPickupsStatement,
  handoffSummaryStatement,
  insertHandoffStatement,
  recordPickupStatements,
  supersedeHandoffsStatement,
  visibleHandoffStatement,
  visibleHandoffsStatement,
} from './handoff-statements';

export function sqlHandoffRepository({ database }: { database: SqlDatabase }): HandoffRepository {
  return {
    supersedeOpenHandoffs: ({ boxId, title, at }) => database.run(supersedeHandoffsStatement({ boxId, title, at })),
    insertHandoff: async ({ handoff }) => {
      const inserted = await database.first<{ id: number }>(insertHandoffStatement(handoff));
      if (inserted === null) throw new Error(HANDOFF_INSERT_MISSING_MESSAGE);
      return inserted.id;
    },
    visibleHandoffs: ({ scope, beforeId, limit, since }) =>
      database.all<HandoffListRecord>(visibleHandoffsStatement({ scope, beforeId, limit, since })),
    visibleHandoff: ({ scope, handoffId, since }) => database.first<HandoffRecord>(visibleHandoffStatement({ scope, handoffId, since })),
    openHandoffCount: async ({ scope, since }) => {
      const row = await database.first<{ open: number }>(handoffSummaryStatement({ scope, since }));
      if (row === null) throw new Error(HANDOFF_COUNT_MISSING_MESSAGE);
      return row.open;
    },
    recordPickup: ({ handoffId, model, at, keep, audit }) =>
      database.transaction([...recordPickupStatements({ handoffId, model, at, keep }), auditStatement(audit)]),
    pickups: ({ handoffId }) => database.all<HandoffPickupRecord>(handoffPickupsStatement({ handoffId })),
    close: ({ scope, handoffId, at, audit }) =>
      database.transaction([closeHandoffStatement({ scope, handoffId, at }), auditStatement(audit)]),
  };
}
