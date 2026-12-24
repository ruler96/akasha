import {
  HANDOFF_COUNT_MISSING_MESSAGE,
  HANDOFF_INSERT_MISSING_MESSAGE,
  type HandoffRecord,
  type HandoffRepository,
  type HandoffListRecord,
  boxScopeOf,
  type HandoffPickupRecord,
  type SqlDatabase,
} from '@akasha/core';
import {
  closeHandoffStatement,
  handoffAttachedSourceIdsStatement,
  handoffPickupsStatement,
  insertHandoffAttachmentsStatement,
  handoffSummaryStatement,
  insertHandoffStatement,
  recordPickupStatements,
  supersedeHandoffsStatement,
  visibleHandoffStatement,
  visibleHandoffsStatement,
} from './handoff-statements';
import { sqlWriteOperation } from './unit-of-work';

export function sqlHandoffRepository({ database }: { database: SqlDatabase }): HandoffRepository {
  return {
    supersedeOpenHandoffs: ({ boxId, title, at }) => database.run(supersedeHandoffsStatement({ boxId, title, at })),
    insertHandoff: async ({ handoff }) => {
      const inserted = await database.first<{ id: number }>(insertHandoffStatement(handoff));
      if (inserted === null) throw new Error(HANDOFF_INSERT_MISSING_MESSAGE);
      await database.run(insertHandoffAttachmentsStatement({ handoffId: inserted.id, sourceIds: handoff.attachedSourceIds }));
      return inserted.id;
    },
    visibleHandoffs: ({ scope, beforeId, limit, since }) =>
      database.all<HandoffListRecord>(visibleHandoffsStatement({ boxScope: boxScopeOf({ scope }), beforeId, limit, since })),
    visibleHandoff: ({ scope, handoffId, since }) =>
      database.first<HandoffRecord>(visibleHandoffStatement({ boxScope: boxScopeOf({ scope }), handoffId, since })),
    openHandoffCount: async ({ scope, since }) => {
      const row = await database.first<{ open: number }>(handoffSummaryStatement({ boxScope: boxScopeOf({ scope }), since }));
      if (row === null) throw new Error(HANDOFF_COUNT_MISSING_MESSAGE);
      return row.open;
    },
    recordPickupOperation: ({ handoffId, model, at, keep }) =>
      sqlWriteOperation({ statements: recordPickupStatements({ handoffId, model, at, keep }) }),
    pickups: ({ handoffId }) => database.all<HandoffPickupRecord>(handoffPickupsStatement({ handoffId })),
    attachedSourceIds: async ({ handoffId }) =>
      (await database.all<{ sourceId: string }>(handoffAttachedSourceIdsStatement({ handoffId }))).map((row) => row.sourceId),
    closeOperation: ({ scope, handoffId, at }) =>
      sqlWriteOperation({ statements: [closeHandoffStatement({ boxScope: boxScopeOf({ scope }), handoffId, at })] }),
  };
}
