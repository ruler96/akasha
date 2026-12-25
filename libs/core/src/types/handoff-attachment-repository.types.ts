import type { HandoffAttachmentMime } from '../handoff-attachment-store';

export type NewHandoffAttachment = { sha256: string; name: string; mime: HandoffAttachmentMime; bytes: number };

export type HandoffAttachmentRecord = NewHandoffAttachment & { id: number; handoffId: number; createdAt: string };

export type HandoffAttachmentReadRecord = { pickupId: number; attachmentId: number; bytesRead: number; done: boolean };
