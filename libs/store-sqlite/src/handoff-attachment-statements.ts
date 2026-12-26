import { type BoxScope, type HandoffAttachmentRecord, type NewHandoffAttachment } from '@akasha/core';
import type { SqlStatement } from './types/sql-database.types';
import { rowScopeClauseSql } from './box-scope-sql';

const ATTACHMENT_COLUMNS = 'id, handoff_id AS handoffId, sha256, name, mime, bytes, created_at AS createdAt';

export function insertHandoffAttachmentStatements({
  handoffId,
  attachments,
  at,
}: {
  handoffId: number;
  attachments: NewHandoffAttachment[];
  at: string;
}): SqlStatement[] {
  return attachments.map((attachment) => ({
    sql: 'INSERT INTO handoff_attachments (handoff_id, sha256, name, mime, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    params: [handoffId, attachment.sha256, attachment.name, attachment.mime, attachment.bytes, at],
  }));
}

export function handoffAttachmentsStatement({ handoffId }: { handoffId: number }): SqlStatement {
  return {
    sql: `SELECT ${ATTACHMENT_COLUMNS} FROM handoff_attachments WHERE handoff_id = ? ORDER BY id`,
    params: [handoffId],
  };
}

export function handoffAttachmentStatement({ handoffId, attachmentId }: { handoffId: number; attachmentId: number }): SqlStatement {
  return {
    sql: `SELECT ${ATTACHMENT_COLUMNS} FROM handoff_attachments WHERE handoff_id = ? AND id = ?`,
    params: [handoffId, attachmentId],
  };
}

export function handoffAttachmentReadsStatement({ handoffId }: { handoffId: number }): SqlStatement {
  return {
    sql: `SELECT r.pickup_id AS pickupId, r.attachment_id AS attachmentId, r.bytes_read AS bytesRead, r.done AS done
      FROM handoff_attachment_reads r
      JOIN handoff_attachments a ON a.id = r.attachment_id
      WHERE a.handoff_id = ?
      ORDER BY r.pickup_id, r.attachment_id`,
    params: [handoffId],
  };
}

export function latestHandoffPickupIdStatement({ handoffId }: { handoffId: number }): SqlStatement {
  return {
    sql: 'SELECT id FROM handoff_pickups WHERE handoff_id = ? ORDER BY id DESC LIMIT 1',
    params: [handoffId],
  };
}

export function recordHandoffAttachmentReadStatement({
  pickupId,
  attachmentId,
  bytesRead,
  done,
}: {
  pickupId: number;
  attachmentId: number;
  bytesRead: number;
  done: boolean;
}): SqlStatement {
  return {
    sql: `INSERT INTO handoff_attachment_reads (pickup_id, attachment_id, bytes_read, done) VALUES (?, ?, ?, ?)
      ON CONFLICT (pickup_id, attachment_id) DO UPDATE SET
        bytes_read = MAX(bytes_read, excluded.bytes_read),
        done = MAX(done, excluded.done)`,
    params: [pickupId, attachmentId, bytesRead, done ? 1 : 0],
  };
}

export function deleteHandoffAttachmentsStatements({ handoffId }: { handoffId: number }): SqlStatement[] {
  return [
    {
      sql: `DELETE FROM handoff_attachment_reads WHERE attachment_id IN (SELECT id FROM handoff_attachments WHERE handoff_id = ?)`,
      params: [handoffId],
    },
    { sql: 'DELETE FROM handoff_attachments WHERE handoff_id = ?', params: [handoffId] },
  ];
}

export function openHandoffAttachmentBytesStatement({ boxScope, since }: { boxScope: BoxScope; since: string }): SqlStatement {
  const visibility = rowScopeClauseSql({ boxScope, prefix: 'h.' });
  return {
    sql: `SELECT COALESCE(SUM(a.bytes), 0) AS bytes FROM handoff_attachments a
      JOIN handoffs h ON h.id = a.handoff_id JOIN boxes b ON b.id = h.box_id
      WHERE h.closed_at IS NULL AND h.created_at > ?${visibility.sql}`,
    params: [since, ...visibility.params],
  };
}

export function expiredHandoffAttachmentIdsStatement({ since }: { since: string }): SqlStatement {
  return {
    sql: `SELECT DISTINCT h.id AS handoffId FROM handoffs h JOIN handoff_attachments a ON a.handoff_id = h.id
      WHERE h.closed_at IS NULL AND h.created_at <= ?`,
    params: [since],
  };
}
