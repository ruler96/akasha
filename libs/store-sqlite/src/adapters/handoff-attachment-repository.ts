import {
  boxScopeOf,
  type HandoffAttachmentReadRecord,
  type HandoffAttachmentRecord,
  type HandoffAttachmentRepository,
  type SqlDatabase,
} from '@akasha/core';
import {
  deleteHandoffAttachmentsStatements,
  handoffAttachmentReadsStatement,
  handoffAttachmentStatement,
  handoffAttachmentsStatement,
  insertHandoffAttachmentStatements,
  latestHandoffPickupIdStatement,
  expiredHandoffAttachmentIdsStatement,
  openHandoffAttachmentBytesStatement,
  recordHandoffAttachmentReadStatement,
} from './handoff-attachment-statements';
import { sqlWriteOperation } from './unit-of-work';

const HANDOFF_ATTACHMENT_BYTES_MISSING_MESSAGE = 'Summing the attachment bytes returned no row';

export function sqlHandoffAttachmentRepository({ database }: { database: SqlDatabase }): HandoffAttachmentRepository {
  return {
    insertAttachmentsOperation: ({ handoffId, attachments, at }) =>
      sqlWriteOperation({ statements: insertHandoffAttachmentStatements({ handoffId, attachments, at }) }),
    attachments: ({ handoffId }) => database.all<HandoffAttachmentRecord>(handoffAttachmentsStatement({ handoffId })),
    attachment: ({ handoffId, attachmentId }) =>
      database.first<HandoffAttachmentRecord>(handoffAttachmentStatement({ handoffId, attachmentId })),
    reads: async ({ handoffId }) =>
      (
        await database.all<{ pickupId: number; attachmentId: number; bytesRead: number; done: number }>(
          handoffAttachmentReadsStatement({ handoffId }),
        )
      ).map((row): HandoffAttachmentReadRecord => ({ ...row, done: row.done === 1 })),
    latestPickupId: async ({ handoffId }) => {
      const row = await database.first<{ id: number }>(latestHandoffPickupIdStatement({ handoffId }));
      return row === null ? null : row.id;
    },
    recordReadOperation: ({ pickupId, attachmentId, bytesRead, done }) =>
      sqlWriteOperation({ statements: [recordHandoffAttachmentReadStatement({ pickupId, attachmentId, bytesRead, done })] }),
    deleteOperation: ({ handoffId }) => sqlWriteOperation({ statements: deleteHandoffAttachmentsStatements({ handoffId }) }),
    expiredHandoffIds: async ({ since }) =>
      (await database.all<{ handoffId: number }>(expiredHandoffAttachmentIdsStatement({ since }))).map((row) => row.handoffId),
    openBytes: async ({ scope, since }) => {
      const row = await database.first<{ bytes: number }>(openHandoffAttachmentBytesStatement({ boxScope: boxScopeOf({ scope }), since }));
      if (row === null) throw new Error(HANDOFF_ATTACHMENT_BYTES_MISSING_MESSAGE);
      return row.bytes;
    },
  };
}
