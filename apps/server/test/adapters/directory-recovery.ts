import type { DirectoryRecoveryPort, RecoveryEventRow } from '../directory-recovery-port';

export function directoryRecoveryOf({ database }: { database: D1Database }): DirectoryRecoveryPort {
  return {
    recoveryEventRows: async ({ ownerId }) => {
      const rows = await database
        .prepare('SELECT kind, status, failure, bookmark, reason, requested_by FROM brain_recovery_events WHERE owner_id = ? ORDER BY id')
        .bind(ownerId)
        .all<RecoveryEventRow>();
      return rows.results;
    },
  };
}
