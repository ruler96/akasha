import type { GrantScope } from './boxes';
import type { HandoffAttachmentMime } from './handoff-attachment-store';
import type { WriteOperation } from './unit-of-work';

export type NewHandoffAttachment = { sha256: string; name: string; mime: HandoffAttachmentMime; bytes: number };

export type HandoffAttachmentRecord = NewHandoffAttachment & { id: number; handoffId: number; createdAt: string };

export type HandoffAttachmentReadRecord = { pickupId: number; attachmentId: number; bytesRead: number; done: boolean };

export type HandoffAttachmentRepository = {
  insertAttachmentsOperation({
    handoffId,
    attachments,
    at,
  }: {
    handoffId: number;
    attachments: NewHandoffAttachment[];
    at: string;
  }): WriteOperation;
  attachments({ handoffId }: { handoffId: number }): Promise<HandoffAttachmentRecord[]>;
  attachment({ handoffId, attachmentId }: { handoffId: number; attachmentId: number }): Promise<HandoffAttachmentRecord | null>;
  reads({ handoffId }: { handoffId: number }): Promise<HandoffAttachmentReadRecord[]>;
  latestPickupId({ handoffId }: { handoffId: number }): Promise<number | null>;
  recordReadOperation({
    pickupId,
    attachmentId,
    bytesRead,
    done,
  }: {
    pickupId: number;
    attachmentId: number;
    bytesRead: number;
    done: boolean;
  }): WriteOperation;
  deleteOperation({ handoffId }: { handoffId: number }): WriteOperation;
  openBytes({ scope, since }: { scope: GrantScope; since: string }): Promise<number>;
  expiredHandoffIds({ since }: { since: string }): Promise<number[]>;
};
