import type { HandoffAttachmentBlobStore } from '@akasha/core';

const UNUSED_BLOBS_MESSAGE = 'This test context does not write handoff attachments';

export const unusedHandoffAttachmentBlobs: HandoffAttachmentBlobStore = {
  write: () => Promise.reject(new Error(UNUSED_BLOBS_MESSAGE)),
  readRange: () => Promise.reject(new Error(UNUSED_BLOBS_MESSAGE)),
  remove: () => Promise.reject(new Error(UNUSED_BLOBS_MESSAGE)),
};
