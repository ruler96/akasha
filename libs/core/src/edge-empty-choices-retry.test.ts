import { describe, expect, it } from 'vitest';
import { EDGE_MISSING_CHOICE_PATH, retryOnEmptyChoicesOf } from './edge-empty-choices-retry';
import { EdgeExtractionFailureReason, type EdgeExtractionFailure, type EmptyChoicesReply } from './edge-extractor-port';

const COST_USD = 0.002;
const EMPTY: EmptyChoicesReply = { emptyChoicesCostUsd: COST_USD };

type Answer = { content: string; costUsd: number };

function attemptsOf({ replies }: { replies: (Answer | EdgeExtractionFailure | EmptyChoicesReply)[] }) {
  const calls: number[] = [];
  const attempt = async () => {
    calls.push(calls.length);
    const reply = replies[calls.length - 1];
    if (reply === undefined) throw new Error('unexpected attempt');
    return reply;
  };
  return { attempt, calls };
}

describe('retryOnEmptyChoicesOf', () => {
  it('returns the first answer without a second attempt', async () => {
    const { attempt, calls } = attemptsOf({ replies: [{ content: 'ok', costUsd: COST_USD }] });
    expect(await retryOnEmptyChoicesOf({ attempt })).toEqual({ content: 'ok', costUsd: COST_USD });
    expect(calls).toHaveLength(1);
  });

  it('retries once when the first reply has no choices, and charges both attempts', async () => {
    const { attempt, calls } = attemptsOf({ replies: [EMPTY, { content: 'ok', costUsd: COST_USD }] });
    expect(await retryOnEmptyChoicesOf({ attempt })).toEqual({ content: 'ok', costUsd: 2 * COST_USD });
    expect(calls).toHaveLength(2);
  });

  it('fails with the choices path after a second empty reply, charging both attempts', async () => {
    const { attempt, calls } = attemptsOf({ replies: [EMPTY, EMPTY] });
    expect(await retryOnEmptyChoicesOf({ attempt })).toEqual({
      reason: EdgeExtractionFailureReason.InvalidResponse,
      costUsd: 2 * COST_USD,
      invalidPath: EDGE_MISSING_CHOICE_PATH,
    });
    expect(calls).toHaveLength(2);
  });

  it('keeps the failure of the retry and adds the first attempt to its known cost', async () => {
    const failure: EdgeExtractionFailure = { reason: EdgeExtractionFailureReason.Truncated, costUsd: COST_USD, invalidPath: null };
    const { attempt } = attemptsOf({ replies: [EMPTY, failure] });
    expect(await retryOnEmptyChoicesOf({ attempt })).toEqual({ ...failure, costUsd: 2 * COST_USD });
  });

  it('leaves the cost unknown when the retry failed without a known cost', async () => {
    const failure: EdgeExtractionFailure = { reason: EdgeExtractionFailureReason.Timeout, costUsd: null, invalidPath: null };
    const { attempt } = attemptsOf({ replies: [EMPTY, failure] });
    expect(await retryOnEmptyChoicesOf({ attempt })).toEqual({ ...failure, costUsd: null });
  });
});
