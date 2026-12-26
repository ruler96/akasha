import type { HandoffAttachmentInspectionPort } from '../handoff-attachment-inspection-port';
import type { SqlDatabase } from '@akasha/store-sqlite';
import { countOf } from './sql-count';

export function sqlHandoffAttachmentInspectionOf({ database }: { database: SqlDatabase }): HandoffAttachmentInspectionPort {
  return {
    readCount: ({ handoffId }) =>
      countOf({
        database,
        sql: 'SELECT COUNT(*) AS total FROM handoff_attachment_reads r JOIN handoff_attachments a ON a.id = r.attachment_id WHERE a.handoff_id = ?',
        params: [handoffId],
      }),
    attachmentRowCount: ({ handoffId }) =>
      countOf({ database, sql: 'SELECT COUNT(*) AS total FROM handoff_attachments WHERE handoff_id = ?', params: [handoffId] }),
  };
}
