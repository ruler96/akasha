import type {
  NewHandoffAttachment,
  HandoffAttachmentRecord,
  HandoffAttachmentReadRecord,
} from './types/handoff-attachment-repository.types';
import type { BoxScope } from './types/boxes.types';
import type { WriteOperation } from './types/unit-of-work.types';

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
  openBytes({ boxScope, since }: { boxScope: BoxScope; since: string }): Promise<number>;
  expiredHandoffIds({ since }: { since: string }): Promise<number[]>;
};
