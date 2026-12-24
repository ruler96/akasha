import type { RecoveryEvent, RecoveryEvents } from '../brain-recovery';

const OWNER_EXISTS_SQL = 'SELECT id FROM owners WHERE id = ?';
const RECORD_EVENT_SQL = 'INSERT INTO brain_recovery_events (owner_id, kind, bookmark, reason, at) VALUES (?, ?, ?, ?, ?)';

export function d1BrainRecoveryEventsOf({ directory }: { directory: D1Database }): RecoveryEvents {
  return {
    ownerExists: async ({ ownerId }) => {
      const row = await directory.prepare(OWNER_EXISTS_SQL).bind(ownerId).first();
      return row !== null;
    },
    record: async ({ ownerId, kind, bookmark, reason, at }: RecoveryEvent) => {
      await directory.prepare(RECORD_EVENT_SQL).bind(ownerId, kind, bookmark, reason, at).run();
    },
  };
}
