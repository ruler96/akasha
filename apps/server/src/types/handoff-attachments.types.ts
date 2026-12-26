import { HandoffAttachmentMime, type NewHandoffAttachment } from '@akasha/core';

export type HandoffAttachmentInput = { name: string; mime: HandoffAttachmentMime; contentBase64: string };

export type DecodedHandoffAttachment = NewHandoffAttachment & { body: Uint8Array };

export type DecodedHandoffAttachments = { problem: string | null; attachments: DecodedHandoffAttachment[] };

export type AttachmentReadChunk = { body: Uint8Array; nextOffset: number | null };

export type HandoffAttachmentKeyOf = ({ handoffId, sha256 }: { handoffId: number; sha256: string }) => string;
