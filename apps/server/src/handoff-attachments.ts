import {
  HandoffAttachmentMime,
  type HandoffAttachmentBlobStore,
  type HandoffAttachmentRepository,
  type UnitOfWork,
  type HandoffAttachmentReadRecord,
  type HandoffAttachmentRecord,
  type NewHandoffAttachment,
  type RecordDigestPort,
} from '@akasha/core';
import {
  HANDOFF_ATTACHMENT_MAX_BYTES,
  HANDOFF_ATTACHMENT_READ_CHUNK_BYTES,
  HANDOFF_ATTACHMENTS_MAX_COUNT,
  HANDOFF_ATTACHMENTS_MAX_TOTAL_BYTES,
} from './constants';

export type HandoffAttachmentInput = { name: string; mime: HandoffAttachmentMime; contentBase64: string };

export type DecodedHandoffAttachment = NewHandoffAttachment & { body: Uint8Array };

export type DecodedHandoffAttachments = { problem: string | null; attachments: DecodedHandoffAttachment[] };

export type AttachmentReadChunk = { body: Uint8Array; nextOffset: number | null };

const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;
const BASE64_UNIT_LENGTH = 4;

function isBase64Text({ text }: { text: string }): boolean {
  return BASE64_PATTERN.test(text) && text.length % BASE64_UNIT_LENGTH === 0;
}

function bytesOf({ text }: { text: string }): Uint8Array<ArrayBuffer> {
  return new Uint8Array(Array.from(atob(text), (character) => character.charCodeAt(0)));
}

function refusalOf({ problem }: { problem: string }): DecodedHandoffAttachments {
  return { problem, attachments: [] };
}

export async function decodedAttachmentsOf({
  inputs,
  digest,
}: {
  inputs: HandoffAttachmentInput[];
  digest: RecordDigestPort;
}): Promise<DecodedHandoffAttachments> {
  if (inputs.length > HANDOFF_ATTACHMENTS_MAX_COUNT) {
    return refusalOf({ problem: `A handoff takes at most ${HANDOFF_ATTACHMENTS_MAX_COUNT} attachments, got ${inputs.length}` });
  }
  const invalidInput = inputs.find((input) => !isBase64Text({ text: input.contentBase64 }));
  if (invalidInput !== undefined) return refusalOf({ problem: `Attachment ${invalidInput.name} is not valid base64` });
  const decoded = inputs.map((input) => ({ input, body: bytesOf({ text: input.contentBase64 }) }));
  const oversized = decoded.find((entry) => entry.body.length > HANDOFF_ATTACHMENT_MAX_BYTES);
  if (oversized !== undefined) {
    return refusalOf({
      problem: `Attachment ${oversized.input.name} is ${oversized.body.length} bytes, the limit is ${HANDOFF_ATTACHMENT_MAX_BYTES}`,
    });
  }
  const totalBytes = decoded.reduce((total, entry) => total + entry.body.length, 0);
  if (totalBytes > HANDOFF_ATTACHMENTS_MAX_TOTAL_BYTES) {
    return refusalOf({ problem: `Attachments total ${totalBytes} bytes, the limit is ${HANDOFF_ATTACHMENTS_MAX_TOTAL_BYTES}` });
  }
  const withDigests = await Promise.all(
    decoded.map(async (entry) => ({ ...entry, sha256: await digest.digestOfBytes({ bytes: entry.body }) })),
  );
  const unique = withDigests.filter((entry, index) => withDigests.findIndex((other) => other.sha256 === entry.sha256) === index);
  return {
    problem: null,
    attachments: unique.map((entry) => ({
      sha256: entry.sha256,
      name: entry.input.name,
      mime: entry.input.mime,
      bytes: entry.body.length,
      body: entry.body,
    })),
  };
}

export async function storeAttachmentBodiesOf({
  blobs,
  handoffId,
  attachments,
}: {
  blobs: HandoffAttachmentBlobStore;
  handoffId: number;
  attachments: DecodedHandoffAttachment[];
}): Promise<void> {
  try {
    await Promise.all(attachments.map((attachment) => blobs.write({ handoffId, sha256: attachment.sha256, body: attachment.body })));
  } catch (error) {
    await removeAttachmentBodiesOf({ blobs, handoffId, sha256s: attachments.map((attachment) => attachment.sha256) });
    throw error;
  }
}

export async function removeAttachmentBodiesOf({
  blobs,
  handoffId,
  sha256s,
}: {
  blobs: HandoffAttachmentBlobStore;
  handoffId: number;
  sha256s: string[];
}): Promise<void> {
  await Promise.all(sha256s.map((sha256) => blobs.remove({ handoffId, sha256 })));
}

export function pendingAttachmentsOf({
  attachments,
  reads,
  pickupId,
}: {
  attachments: HandoffAttachmentRecord[];
  reads: HandoffAttachmentReadRecord[];
  pickupId: number | null;
}): HandoffAttachmentRecord[] {
  if (pickupId === null) return attachments;
  return attachments.filter(
    (attachment) => !reads.some((read) => read.pickupId === pickupId && read.attachmentId === attachment.id && read.done),
  );
}

export async function pendingAttachmentCountOf({
  repository,
  handoffId,
}: {
  repository: HandoffAttachmentRepository;
  handoffId: number;
}): Promise<number> {
  const attachments = await repository.attachments({ handoffId });
  const pickupId = await repository.latestPickupId({ handoffId });
  const reads = await repository.reads({ handoffId });
  return pendingAttachmentsOf({ attachments, reads, pickupId }).length;
}

export async function attachmentChunkOf({
  blobs,
  handoffId,
  attachment,
  offset,
}: {
  blobs: HandoffAttachmentBlobStore;
  handoffId: number;
  attachment: HandoffAttachmentRecord;
  offset: number;
}): Promise<AttachmentReadChunk | null> {
  const length = Math.min(HANDOFF_ATTACHMENT_READ_CHUNK_BYTES, attachment.bytes - offset);
  const body = await blobs.readRange({ handoffId, sha256: attachment.sha256, offset, length });
  if (body === null) return null;
  const end = offset + length;
  return { body, nextOffset: end === attachment.bytes ? null : end };
}

export function base64Of({ body }: { body: Uint8Array }): string {
  return btoa(Array.from(body, (byte) => String.fromCharCode(byte)).join(''));
}

export async function sweepExpiredAttachmentsOf({
  repository,
  blobs,
  unitOfWork,
  since,
}: {
  repository: HandoffAttachmentRepository;
  blobs: HandoffAttachmentBlobStore;
  unitOfWork: UnitOfWork;
  since: string;
}): Promise<void> {
  const handoffIds = await repository.expiredHandoffIds({ since });
  await Promise.all(
    handoffIds.map(async (handoffId) => {
      const attachments = await repository.attachments({ handoffId });
      await removeAttachmentBodiesOf({ blobs, handoffId, sha256s: attachments.map((attachment) => attachment.sha256) });
      await unitOfWork.commit({ operations: [repository.deleteOperation({ handoffId })] });
    }),
  );
}
