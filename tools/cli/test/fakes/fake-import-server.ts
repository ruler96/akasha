import { type Fetcher } from '@akasha/client';
import { createHash } from 'node:crypto';
import {
  AuthenticationExpiredError,
  AttachmentOutcome,
  HTTP_BAD_REQUEST_STATUS_CODE,
  HTTP_NOT_FOUND_STATUS_CODE,
  HTTP_SERVER_ERROR_STATUS_CODE,
  HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
  HTTP_UNAUTHORIZED_STATUS_CODE,
  HTTP_UNPROCESSABLE_STATUS_CODE,
  ToolRefusedError,
  IMPORT_DUPLICATE_REASON,
  ImportOutcome,
  MEDIA_ATTENTION_LIST_LIMIT,
  MEDIA_PENDING_LIST_LIMIT,
  MediaJobStatus,
  Tool,
  refusedMediaOf,
} from '@akasha/core';
import { nodePauseOf } from '../../src/adapters/node-adapters';
import { NEVER_ABORTED_SIGNAL } from '../../src/constants';
import { createFakeBrainConnection } from '@akasha/core/test-support';
import { brainConnectionOf } from '../adapters/brain-connection';
import { SERVER_URL, TOKEN } from './fake-server';
import { answeredResponseOf, toolRequestOf, type ToolRequest } from './tool-envelope';

export type FakeImportServer = {
  fetcher: Fetcher;
  brain: ReturnType<typeof createFakeBrainConnection>;
  boxes: Map<string, Record<string, unknown>>;
  itemBoxes: Map<string, string>;
  references: Map<string, string>;
  restoreBatches: { records: Record<string, unknown>[]; isLastBatch: boolean; format: unknown; restart: boolean }[];
  media: Map<string, { mime: string; size: number; authorization: string | null }>;
  partUploads: number[];
  linked: Map<string, Set<string>>;
  attachments: FakeAttachment[];
};

type FakeAttachment = { externalReference: string; sha256s: string[]; renditionOf?: string };

type FakeHold = { currentBox: string; floor: string; suggestedBox: string | null };
export type FakeExtractionItem = {
  sourceId: string;
  sha256: string;
  mime: string;
  status: MediaJobStatus;
  reason: string | null;
  hold: FakeHold | null;
};
export type FakeAwaitingAttachment = { sourceId: string; sha256: string };

export type FakePendingJob = { sourceId: string; sha256: string; mime: string; reason: string; nextAttemptAt: string };

const MEDIA_PATH = /\/media\/([0-9a-f]{64})$/;
const UPLOAD_PATH = /\/media\/([0-9a-f]{64})\/uploads(?:\/([^/]+)(?:\/(complete|\d+))?)?$/;
const RESTORE_DISCARDED_MESSAGE =
  'restore session discarded after a refused batch; to start again, send restart: true on the first batch of the new attempt';
const EXPIRING_TOOLS: string[] = [Tool.ImportSources, Tool.RestoreRecords];
const MEDIA_MIME_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i;
export const REJECTED_MARKER = 'REJECT-ME';
export const FLOOR_MARKER = 'FLOOR-ME';
export const SUGGESTED_BOX = 'work-confidential';

type FakeItem = { externalReference: string; text: string; box: string; media: string[] };

export function createFakeImportServer({
  expireAfterBatches = null,
  existingBoxes = [],
  rateLimitedCalls = 0,
  retryAfter = null,
  failPartNumberOnce = null,
  delayMilliseconds = 0,
  extractionItems = [],
  awaitingAttachment = [],
  pending = [],
  preparesMedia,
  refuseRestoreCall = null,
}: {
  expireAfterBatches?: number | null;
  existingBoxes?: Record<string, unknown>[];
  rateLimitedCalls?: number;
  retryAfter?: string | null;
  failPartNumberOnce?: number | null;
  delayMilliseconds?: number;
  extractionItems?: FakeExtractionItem[];
  awaitingAttachment?: FakeAwaitingAttachment[];
  pending?: FakePendingJob[];
  preparesMedia?: boolean;
  refuseRestoreCall?: number | null;
}): FakeImportServer {
  let answered = 0;
  let restoreAttempts = 0;
  let restoreRefused = false;
  let pendingFailure = failPartNumberOnce;
  const partUploads: number[] = [];
  const uploads = new Map<string, { mime: string; parts: Map<number, Buffer> }>();
  const references = new Map<string, string>();
  const restoreBatches: FakeImportServer['restoreBatches'] = [];
  const media: FakeImportServer['media'] = new Map();
  const boxes: FakeImportServer['boxes'] = new Map(existingBoxes.map((box) => [String(box.slug), box]));
  const itemBoxes: FakeImportServer['itemBoxes'] = new Map();
  const linked: FakeImportServer['linked'] = new Map();
  const attachments: FakeImportServer['attachments'] = [];

  function attachmentResult({ attachment }: { attachment: FakeAttachment }): Record<string, unknown> {
    const base = { externalReference: attachment.externalReference, sourceId: null, reason: null };
    const linkedShas = attachment.renditionOf === undefined ? attachment.sha256s : [attachment.renditionOf, ...attachment.sha256s];
    const isMediaMissing = linkedShas.some((sha256) => !media.has(sha256));
    if (isMediaMissing) return { ...base, outcome: AttachmentOutcome.Error, reason: 'media is not registered' };
    if (!references.has(attachment.externalReference)) {
      return { ...base, outcome: AttachmentOutcome.Error, reason: 'no live source with this reference' };
    }
    const knownShas = linked.get(attachment.externalReference);
    const known = knownShas === undefined ? new Set<string>() : knownShas;
    const isAlreadyLinked = linkedShas.every((sha256) => known.has(sha256));
    linked.set(attachment.externalReference, new Set([...known, ...linkedShas]));
    const sourceId = `source-${attachment.externalReference}`;
    if (isAlreadyLinked) return { ...base, sourceId, outcome: AttachmentOutcome.Unchanged };
    return { ...base, sourceId, outcome: AttachmentOutcome.Attached };
  }

  function importItems({ items }: { items: FakeItem[] }): string {
    const results = items.map((item, index) => {
      const registeredMedia = item.media.flatMap((sha256) => {
        const registered = media.get(sha256);
        return registered === undefined ? [] : [{ sha256, mime: registered.mime, size: registered.size }];
      });
      const base = {
        index,
        externalReference: item.externalReference,
        sourceId: null,
        suggestedBox: null,
        refusedMedia: refusedMediaOf({ media: registeredMedia }),
      };
      const isFloorRaised = item.text.includes(FLOOR_MARKER) && item.box !== SUGGESTED_BOX;
      if (isFloorRaised) {
        return {
          ...base,
          outcome: ImportOutcome.Error,
          reason: `does not fit box ${item.box}; use box ${SUGGESTED_BOX}`,
          suggestedBox: SUGGESTED_BOX,
        };
      }
      itemBoxes.set(item.externalReference, item.box);
      if (item.text.includes(REJECTED_MARKER)) return { ...base, outcome: ImportOutcome.Error, reason: 'Rejected by the fake server' };
      const hash = createHash('sha256').update(item.text).digest('hex');
      const known = references.get(item.externalReference);
      const isDuplicate = [...references.entries()].some(
        ([reference, knownHash]) => reference !== item.externalReference && knownHash === hash,
      );
      if (known === undefined && isDuplicate) return { ...base, outcome: ImportOutcome.Skipped, reason: IMPORT_DUPLICATE_REASON };
      references.set(item.externalReference, hash);
      if (known === undefined) return { ...base, outcome: ImportOutcome.Created, reason: null };
      if (known === hash) return { ...base, outcome: ImportOutcome.Skipped, reason: 'unchanged' };
      return { ...base, outcome: ImportOutcome.Superseded, reason: null };
    });
    return JSON.stringify({ results });
  }

  async function pauseOf(): Promise<void> {
    if (delayMilliseconds > 0) await nodePauseOf()({ milliseconds: delayMilliseconds, signal: NEVER_ABORTED_SIGNAL });
  }

  function isExpired({ name }: { name: string }): boolean {
    const toolCalls = brain.calls.filter((call) => call.tool === name).length;
    return expireAfterBatches !== null && EXPIRING_TOOLS.includes(name) && toolCalls > expireAfterBatches;
  }

  async function toolAnswerOf({ name, toolArguments }: ToolRequest): Promise<string> {
    const items = Array.isArray(toolArguments.items) ? (toolArguments.items as FakeItem[]) : [];
    const records = Array.isArray(toolArguments.records) ? (toolArguments.records as Record<string, unknown>[]) : [];
    if (name === Tool.ImportSources) return importItems({ items });
    if (name === Tool.AttachMedia) {
      const received = toolArguments.attachments as FakeAttachment[];
      attachments.push(...received);
      return JSON.stringify({ results: received.map((attachment) => attachmentResult({ attachment })) });
    }
    if (name === Tool.ExtractionStatus) {
      const countOf = (status: MediaJobStatus): number => extractionItems.filter((item) => item.status === status).length;
      const counts = Object.fromEntries(
        Object.values(MediaJobStatus).map((status) => [status, status === MediaJobStatus.Done ? media.size : countOf(status)]),
      );
      const offset = toolArguments.offset as number;
      const page = extractionItems.slice(offset, offset + MEDIA_ATTENTION_LIST_LIMIT);
      const awaitingOffset = toolArguments.awaitingOffset as number;
      const awaitingPage = awaitingAttachment.slice(awaitingOffset, awaitingOffset + MEDIA_ATTENTION_LIST_LIMIT);
      const pendingOffset = toolArguments.pendingOffset as number;
      const pendingPage = pending.slice(pendingOffset, pendingOffset + MEDIA_PENDING_LIST_LIMIT);
      return JSON.stringify({
        counts,
        items: page,
        itemTotal: extractionItems.length,
        awaitingAttachment: awaitingPage,
        awaitingAttachmentTotal: awaitingAttachment.length,
        pending: pendingPage,
        pendingTotal: pending.length,
        preparesMedia,
      });
    }
    if (name === Tool.ExtractionRetryFailed) {
      return JSON.stringify({ retried: extractionItems.filter((item) => item.status === MediaJobStatus.Failed).length });
    }
    if (name === Tool.ListBoxes) return JSON.stringify([...boxes.values()]);
    if (name === Tool.CreateBox) {
      boxes.set(String(toolArguments.slug), toolArguments);
      return JSON.stringify(toolArguments);
    }
    if (name === Tool.RestoreRecords) {
      restoreAttempts += 1;
      if (restoreAttempts === refuseRestoreCall) restoreRefused = true;
      if (restoreAttempts === refuseRestoreCall || (restoreRefused && toolArguments.restart !== true))
        throw new ToolRefusedError(RESTORE_DISCARDED_MESSAGE);
      restoreRefused = false;
      restoreBatches.push({
        records,
        isLastBatch: toolArguments.isLastBatch === true,
        format: toolArguments.format,
        restart: toolArguments.restart === true,
      });
      return JSON.stringify({ restored: records.length, finished: toolArguments.isLastBatch === true });
    }
    throw new ToolRefusedError(`Unknown tool ${name}`);
  }

  async function answerTextOf(request: ToolRequest): Promise<string> {
    await pauseOf();
    if (isExpired({ name: request.name })) throw new AuthenticationExpiredError();
    return toolAnswerOf(request);
  }

  const fetcher: Fetcher = async (input, init) => {
    answered += 1;
    await pauseOf();
    if (answered <= rateLimitedCalls) {
      return new Response('slow down', {
        status: HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
        headers: retryAfter === null ? {} : { 'retry-after': retryAfter },
      });
    }
    const headers = new Headers(init?.headers);
    const uploadMatch = UPLOAD_PATH.exec(String(input));
    if (uploadMatch !== null && uploadMatch[1] !== undefined) {
      const [, sha256, uploadSegment, tail] = uploadMatch;
      if (uploadSegment === undefined) {
        if (!MEDIA_MIME_PATTERN.test(String(headers.get('content-type'))))
          return new Response('invalid media type', { status: HTTP_BAD_REQUEST_STATUS_CODE });
        uploads.set(`upload-${uploads.size + 1}`, { mime: String(headers.get('content-type')), parts: new Map() });
        return Response.json({ uploadId: `upload-${uploads.size}` });
      }
      const upload = uploads.get(decodeURIComponent(uploadSegment));
      if (upload === undefined) return new Response('missing', { status: HTTP_NOT_FOUND_STATUS_CODE });
      if (tail === 'complete') {
        const bytes = Buffer.concat([...upload.parts.entries()].sort(([first], [second]) => first - second).map(([, part]) => part));
        if (createHash('sha256').update(bytes).digest('hex') !== sha256)
          return new Response('mismatch', { status: HTTP_UNPROCESSABLE_STATUS_CODE });
        media.set(sha256, { mime: upload.mime, size: bytes.length, authorization: headers.get('authorization') });
        return Response.json({ sha256, size: bytes.length });
      }
      const partNumber = Number(tail);
      partUploads.push(partNumber);
      if (pendingFailure === partNumber) {
        pendingFailure = null;
        return new Response('boom', { status: HTTP_SERVER_ERROR_STATUS_CODE });
      }
      upload.parts.set(partNumber, Buffer.from(init?.body as Uint8Array));
      return Response.json({ partNumber, etag: `etag-${partNumber}` });
    }
    const mediaMatch = MEDIA_PATH.exec(String(input));
    if (mediaMatch !== null && mediaMatch[1] !== undefined) {
      const sha256 = mediaMatch[1];
      if (!MEDIA_MIME_PATTERN.test(String(headers.get('content-type'))))
        return new Response('invalid media type', { status: HTTP_BAD_REQUEST_STATUS_CODE });
      const bytes = Buffer.from(init?.body as Uint8Array);
      const digest = createHash('sha256').update(bytes).digest('hex');
      if (digest !== sha256) return new Response('mismatch', { status: HTTP_UNPROCESSABLE_STATUS_CODE });
      media.set(sha256, { mime: String(headers.get('content-type')), size: bytes.length, authorization: headers.get('authorization') });
      return Response.json({ sha256, size: bytes.length });
    }
    try {
      return await answeredResponseOf({ answerTextOf: brain.callToolText, request: toolRequestOf({ init }) });
    } catch (error) {
      if (!(error instanceof AuthenticationExpiredError)) throw error;
      return new Response('expired', { status: HTTP_UNAUTHORIZED_STATUS_CODE });
    }
  };
  const brain = createFakeBrainConnection({
    answerTextOf,
    media: brainConnectionOf({ session: { serverUrl: SERVER_URL, token: TOKEN }, fetcher }).media,
  });
  return {
    fetcher,
    brain,
    boxes,
    itemBoxes,
    references,
    restoreBatches,
    media,
    partUploads,
    linked,
    attachments,
  };
}
