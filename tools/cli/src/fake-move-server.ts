import { MoveOutcome } from '@akasha/core';
import type { Fetcher } from './protocol-client';

export type FakeMoveRequest = { toBox: string; sourceIds: string[]; externalReferences: string[] };

export type FakeMoveServer = { fetcher: Fetcher; requests: FakeMoveRequest[] };

const MISSING_REFERENCE = 'missing';
const MISSING_REASON = 'Source not found';
const UNCHANGED_REFERENCE = 'already-there';

export function createFakeMoveServer(): FakeMoveServer {
  const requests: FakeMoveRequest[] = [];
  const fetcher: Fetcher = async (_input, init) => {
    const { params } = JSON.parse(String(init?.body)) as { params: { arguments: Record<string, unknown> } };
    const { toBox, sourceIds, externalReferences } = params.arguments;
    const request = {
      toBox: String(toBox),
      sourceIds: Array.isArray(sourceIds) ? sourceIds.map(String) : [],
      externalReferences: Array.isArray(externalReferences) ? externalReferences.map(String) : [],
    };
    requests.push(request);
    const results = [...request.sourceIds, ...request.externalReferences].map((requested) => {
      if (requested === MISSING_REFERENCE) return { requested, outcome: MoveOutcome.Error, sourceId: null, reason: MISSING_REASON };
      if (requested === UNCHANGED_REFERENCE) return { requested, outcome: MoveOutcome.Unchanged, sourceId: requested, reason: null };
      return { requested, outcome: MoveOutcome.Moved, sourceId: requested, reason: null };
    });
    const payload = { toBox: request.toBox, results };
    return Response.json({ jsonrpc: '2.0', id: 1, result: { isError: false, content: [{ type: 'text', text: JSON.stringify(payload) }] } });
  };
  return { fetcher, requests };
}
