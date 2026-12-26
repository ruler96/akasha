import { describe, expect, it } from 'vitest';
import {
  CHUNK_KIND_COMPLETION_MAX_TOKENS,
  ChunkKind,
  EDGE_COMPLETION_MAX_TOKENS,
  EdgeCompletionReplyKind,
  EdgeExtractionFailureReason,
  completionChunkEdgeExtractorOf,
  completionChunkKindJudgeOf,
  completionEdgeExtractorOf,
  type EdgeCompletionPort,
  type EdgeCompletionReply,
  type EdgeCompletionRequest,
} from '../src/index';

const COST_USD = 0.002;
const REQUEST = {
  text: 'texto',
  language: 'pt-BR' as never,
  instructions: 'instrucoes',
  responseSchema: { name: 'n', strict: true, schema: {} },
};

function answered({ status = 200, body }: { status?: number; body: unknown }): EdgeCompletionReply {
  return { kind: EdgeCompletionReplyKind.Answered, status, text: typeof body === 'string' ? body : JSON.stringify(body) };
}

function completionOf({ reply }: { reply: EdgeCompletionReply }): EdgeCompletionPort & { requests: EdgeCompletionRequest[] } {
  const requests: EdgeCompletionRequest[] = [];
  return {
    model: 'fake-model',
    requests,
    complete: async (request) => {
      requests.push(request);
      return reply;
    },
  };
}

function contentReply({ content, finishReason }: { content: string; finishReason?: string | null }): EdgeCompletionReply {
  return answered({ body: { choices: [{ message: { content }, finish_reason: finishReason }], usage: { cost: COST_USD } } });
}

const EMPTY_EDGES = JSON.stringify({ edges: [] });

describe('the completion edge extractor', () => {
  it('asks for the edge token limit and returns the accepted edges with the cost', async () => {
    const completion = completionOf({ reply: contentReply({ content: EMPTY_EDGES }) });
    const outcome = await completionEdgeExtractorOf({ completion }).extract(REQUEST);
    expect(outcome).toEqual({ edges: [], rejections: [], costUsd: COST_USD });
    expect(completion.requests[0]?.maxTokens).toBe(EDGE_COMPLETION_MAX_TOKENS);
  });

  it('maps a rate limit, a rejected key and any other status to its failure, unpaid', async () => {
    const reasonOf = async ({ status }: { status: number }) =>
      completionEdgeExtractorOf({ completion: completionOf({ reply: answered({ status, body: '{}' }) }) }).extract(REQUEST);
    expect(await reasonOf({ status: 429 })).toEqual({ reason: EdgeExtractionFailureReason.RateLimited, costUsd: 0, invalidPath: null });
    expect(await reasonOf({ status: 401 })).toEqual({ reason: EdgeExtractionFailureReason.Unauthorized, costUsd: 0, invalidPath: null });
    expect(await reasonOf({ status: 403 })).toEqual({ reason: EdgeExtractionFailureReason.Unauthorized, costUsd: 0, invalidPath: null });
    expect(await reasonOf({ status: 503 })).toEqual({ reason: EdgeExtractionFailureReason.Unavailable, costUsd: 0, invalidPath: null });
    expect(await reasonOf({ status: 400 })).toEqual({ reason: EdgeExtractionFailureReason.Unavailable, costUsd: 0, invalidPath: null });
  });

  it('maps an unreachable provider to Timeout or Unavailable', async () => {
    const timedOut = completionOf({ reply: { kind: EdgeCompletionReplyKind.Unreachable, timedOut: true } });
    const down = completionOf({ reply: { kind: EdgeCompletionReplyKind.Unreachable, timedOut: false } });
    expect(await completionEdgeExtractorOf({ completion: timedOut }).extract(REQUEST)).toEqual({
      reason: EdgeExtractionFailureReason.Timeout,
      costUsd: 0,
      invalidPath: null,
    });
    expect(await completionEdgeExtractorOf({ completion: down }).extract(REQUEST)).toEqual({
      reason: EdgeExtractionFailureReason.Unavailable,
      costUsd: 0,
      invalidPath: null,
    });
  });

  it('reports an unreadable envelope with unknown cost and a completion without a cost as InvalidResponse', async () => {
    const gateway = completionOf({ reply: answered({ body: '<html>gateway</html>' }) });
    const withoutCost = completionOf({ reply: answered({ body: { choices: [], usage: {} } }) });
    expect(await completionEdgeExtractorOf({ completion: gateway }).extract(REQUEST)).toEqual({
      reason: EdgeExtractionFailureReason.InvalidResponse,
      costUsd: null,
      invalidPath: 'json',
    });
    expect(await completionEdgeExtractorOf({ completion: withoutCost }).extract(REQUEST)).toEqual({
      reason: EdgeExtractionFailureReason.InvalidResponse,
      costUsd: null,
      invalidPath: 'usage',
    });
  });

  it('reports a malformed choice with the cost already billed', async () => {
    const completion = completionOf({ reply: answered({ body: { choices: [{ message: {} }], usage: { cost: COST_USD } } }) });
    const outcome = await completionEdgeExtractorOf({ completion }).extract(REQUEST);
    expect(outcome).toEqual({ reason: EdgeExtractionFailureReason.InvalidResponse, costUsd: COST_USD, invalidPath: 'choices' });
  });

  it('reports a reply cut at the token limit as Truncated and no choices as an empty reply', async () => {
    const truncated = completionOf({ reply: contentReply({ content: '{"edges": [', finishReason: 'length' }) });
    const empty = completionOf({ reply: answered({ body: { choices: [], usage: { cost: COST_USD } } }) });
    expect(await completionEdgeExtractorOf({ completion: truncated }).extract(REQUEST)).toEqual({
      reason: EdgeExtractionFailureReason.Truncated,
      costUsd: COST_USD,
      invalidPath: null,
    });
    expect(await completionEdgeExtractorOf({ completion: empty }).extract(REQUEST)).toEqual({ emptyChoicesCostUsd: COST_USD });
  });

  it('reports content that is not JSON as InvalidResponse with the paid cost', async () => {
    const completion = completionOf({ reply: contentReply({ content: 'não é json' }) });
    expect(await completionEdgeExtractorOf({ completion }).extract(REQUEST)).toEqual({
      reason: EdgeExtractionFailureReason.InvalidResponse,
      costUsd: COST_USD,
      invalidPath: 'json',
    });
  });

  it('counts an edge outside the schema as a rejection and keeps the window', async () => {
    const content = JSON.stringify({ edges: [{ from: 'a', relation: 'stranger', label: 'x', to: 'b', evidence: 'a' }] });
    const completion = completionOf({ reply: contentReply({ content }) });
    expect(await completionEdgeExtractorOf({ completion }).extract(REQUEST)).toEqual({
      edges: [],
      rejections: [{ reason: 'relation', count: 1 }],
      costUsd: COST_USD,
    });
  });
});

describe('the completion chunk extractor and judge', () => {
  it('take the identity model from the completion', () => {
    const completion = completionOf({ reply: contentReply({ content: EMPTY_EDGES }) });
    expect(completionChunkEdgeExtractorOf({ completion }).identity.model).toBe('fake-model');
    expect(completionChunkKindJudgeOf({ completion }).identity.model).toBe('fake-model');
  });

  it('read the kind the model gave and use the judge token limit for the judge', async () => {
    const content = JSON.stringify({ kind: ChunkKind.PersonalNote, edges: [] });
    const completion = completionOf({ reply: contentReply({ content }) });
    expect(await completionChunkEdgeExtractorOf({ completion }).extract(REQUEST)).toEqual({
      kind: ChunkKind.PersonalNote,
      edges: [],
      rejections: [],
      costUsd: COST_USD,
    });
    expect(await completionChunkKindJudgeOf({ completion }).judge(REQUEST)).toEqual({ kind: ChunkKind.PersonalNote, costUsd: COST_USD });
    expect(completion.requests.map(({ maxTokens }) => maxTokens)).toEqual([EDGE_COMPLETION_MAX_TOKENS, CHUNK_KIND_COMPLETION_MAX_TOKENS]);
  });
});
