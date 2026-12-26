import { type RecoveryEvent } from '../types/brain-recovery.types';
import { type RecoveryEvents } from '../recovery-events-port';

const SINGLE_CHANGE = 1;
const OWNER_EXISTS_SQL = 'SELECT id FROM owners WHERE id = ?';
const RECORD_EVENT_SQL =
  'INSERT INTO brain_recovery_events (owner_id, kind, status, bookmark, reason, requested_by, at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id';
const SETTLE_EVENT_SQL = 'UPDATE brain_recovery_events SET status = ?, failure = ? WHERE id = ?';

export function brainRecoveryEventsOf({ directory }: { directory: D1Database }): RecoveryEvents {
  return {
    ownerExists: async ({ ownerId }) => {
      const row = await directory.prepare(OWNER_EXISTS_SQL).bind(ownerId).first();
      return row !== null;
    },
    record: async ({ ownerId, kind, status, bookmark, reason, requestedBy, at }: RecoveryEvent) => {
      const row = await directory
        .prepare(RECORD_EVENT_SQL)
        .bind(ownerId, kind, status, bookmark, reason, requestedBy, at)
        .first<{ id: number }>();
      if (row === null) throw new Error('Recovery event insert returned no row');
      return row.id;
    },
    settle: async ({ eventId, status, failure }) => {
      const result = await directory.prepare(SETTLE_EVENT_SQL).bind(status, failure, eventId).run();
      if (result.meta.changes !== SINGLE_CHANGE) throw new Error('Recovery event settle matched no row');
    },
  };
}
