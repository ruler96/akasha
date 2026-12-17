import { createHash } from 'node:crypto';
import { ImportOutcome, Tool } from '@akasha/core';
import type { Fetcher } from './protocol-client';

export type FakeImportCall = { name: string; itemCount: number };

export type FakeImportServer = {
  fetcher: Fetcher;
  calls: FakeImportCall[];
  boxes: Map<string, Record<string, unknown>>;
  itemBoxes: Map<string, string>;
  references: Map<string, string>;
  restoreBatches: { records: Record<string, unknown>[]; isLastBatch: boolean }[];
  media: Map<string, { mime: string; size: number; authorization: string | null }>;
};

const UNAUTHORIZED = 401;
const UNPROCESSABLE = 422;
const TOO_MANY_REQUESTS = 429;
const MEDIA_PATH = /\/media\/([0-9a-f]{64})$/;
export const REJECTED_MARKER = 'REJECT-ME';
export const FLOOR_MARKER = 'FLOOR-ME';
export const SUGGESTED_BOX = 'work-confidential';

type FakeItem = { externalReference: string; text: string; box: string };

function answer({ payload, isError = false }: { payload: unknown; isError?: boolean }): Response {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  return Response.json({ jsonrpc: '2.0', id: 1, result: { isError, content: [{ type: 'text', text }] } });
}

export function createFakeImportServer({
  expireAfterBatches = null,
  existingBoxes = [],
  rateLimitedCalls = 0,
  retryAfter = null,
}: {
  expireAfterBatches?: number | null;
  existingBoxes?: Record<string, unknown>[];
  rateLimitedCalls?: number;
  retryAfter?: string | null;
}): FakeImportServer {
  let answered = 0;
  const calls: FakeImportCall[] = [];
  const references = new Map<string, string>();
  const restoreBatches: FakeImportServer['restoreBatches'] = [];
  const media: FakeImportServer['media'] = new Map();
  const boxes: FakeImportServer['boxes'] = new Map(existingBoxes.map((box) => [String(box.slug), box]));
  const itemBoxes: FakeImportServer['itemBoxes'] = new Map();

  function importItems({ items }: { items: FakeItem[] }): Response {
    const results = items.map((item, index) => {
      const base = { index, externalReference: item.externalReference, sourceId: null, suggestedBox: null };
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
      references.set(item.externalReference, hash);
      if (known === undefined) return { ...base, outcome: ImportOutcome.Created, reason: null };
      if (known === hash) return { ...base, outcome: ImportOutcome.Skipped, reason: 'unchanged' };
      return { ...base, outcome: ImportOutcome.Superseded, reason: null };
    });
    return answer({ payload: { results } });
  }

  const fetcher: Fetcher = async (input, init) => {
    answered += 1;
    if (answered <= rateLimitedCalls) {
      return new Response('slow down', { status: TOO_MANY_REQUESTS, headers: retryAfter === null ? {} : { 'retry-after': retryAfter } });
    }
    const headers = new Headers(init?.headers);
    const mediaMatch = MEDIA_PATH.exec(String(input));
    if (mediaMatch !== null && mediaMatch[1] !== undefined) {
      const sha256 = mediaMatch[1];
      const bytes = Buffer.from(init?.body as Uint8Array);
      const digest = createHash('sha256').update(bytes).digest('hex');
      if (digest !== sha256) return new Response('mismatch', { status: UNPROCESSABLE });
      media.set(sha256, { mime: String(headers.get('content-type')), size: bytes.length, authorization: headers.get('authorization') });
      return Response.json({ sha256, size: bytes.length });
    }
    const body = JSON.parse(String(init?.body)) as { params: { name: string; arguments: Record<string, unknown> } };
    const { name, arguments: toolArguments } = body.params;
    const items = Array.isArray(toolArguments.items) ? (toolArguments.items as FakeItem[]) : [];
    const records = Array.isArray(toolArguments.records) ? (toolArguments.records as Record<string, unknown>[]) : [];
    calls.push({ name, itemCount: items.length + records.length });
    if (name === Tool.ImportSources) {
      const importCalls = calls.filter((call) => call.name === Tool.ImportSources).length;
      if (expireAfterBatches !== null && importCalls > expireAfterBatches) return new Response('expired', { status: UNAUTHORIZED });
      return importItems({ items });
    }
    if (name === Tool.ListBoxes) return answer({ payload: [...boxes.values()] });
    if (name === Tool.CreateBox) {
      boxes.set(String(toolArguments.slug), toolArguments);
      return answer({ payload: toolArguments });
    }
    if (name === Tool.RestoreRecords) {
      const restoreCalls = calls.filter((call) => call.name === Tool.RestoreRecords).length;
      if (expireAfterBatches !== null && restoreCalls > expireAfterBatches) return new Response('expired', { status: UNAUTHORIZED });
      restoreBatches.push({ records, isLastBatch: toolArguments.isLastBatch === true });
      return answer({ payload: { restored: records.length, finished: toolArguments.isLastBatch === true } });
    }
    return answer({ payload: `Unknown tool ${name}`, isError: true });
  };
  return { fetcher, calls, boxes, itemBoxes, references, restoreBatches, media };
}
