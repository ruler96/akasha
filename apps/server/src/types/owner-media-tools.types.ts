import { AttachmentOutcome, type RefusedMedia } from '@akasha/core';

export type AttachmentResult = {
  externalReference: string;
  outcome: AttachmentOutcome;
  sourceId: string | null;
  reason: string | null;
  refusedMedia: RefusedMedia[];
};
