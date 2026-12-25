import { type Fetcher } from '@akasha/client';
import { MoveOutcome, type BrainConnection } from '@akasha/core';
import { createFakeBrainConnection } from '../../../../libs/core/test/fake-brain-connection';
import { answeredResponseOf, toolRequestOf, type ToolRequest } from './tool-envelope';

type FakeMoveRequest = { toBox: string; sourceIds: string[]; externalReferences: string[] };

export type FakeMoveServer = { fetcher: Fetcher; brain: BrainConnection; requests: FakeMoveRequest[] };

const MISSING_REFERENCE = 'missing';
const MISSING_REASON = 'Source not found';
const UNCHANGED_REFERENCE = 'already-there';

export function createFakeMoveServer(): FakeMoveServer {
  const requests: FakeMoveRequest[] = [];
  async function answerTextOf({ toolArguments }: ToolRequest): Promise<string> {
    const { toBox, sourceIds, externalReferences } = toolArguments;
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
    return JSON.stringify({ toBox: request.toBox, results });
  }
  const fetcher: Fetcher = async (_input, init) => answeredResponseOf({ answerTextOf, request: toolRequestOf({ init }) });
  return { fetcher, brain: createFakeBrainConnection({ answerTextOf }), requests };
}
