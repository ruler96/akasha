import { describe, expect, it } from 'vitest';
import { ChunkKind, isEdgeHidden, needsSampleStageOf, SAMPLE_STAGE_MIN_WINDOW_COUNT, DEFAULT_IGNORED_CHUNK_KINDS } from '../src/chunk-kind';
import { ChunkJudgmentStage, effectiveKindsOf, winningJudgmentOf, type ChunkJudgment } from '../src/chunk-judgment';

const JUDGMENT: Omit<ChunkJudgment, 'kind' | 'injectionSignal' | 'stage'> = {
  sourceId: 'source-a',
  windowIndex: 0,
  windowSha256: 'hash',
  model: 'judge',
  promptVersion: 'v1',
  judgedAt: '2026-12-23T00:00:00.000Z',
};

describe('effective kinds', () => {
  it('is the model kind alone when the literal injection signal did not fire', () => {
    expect(effectiveKindsOf({ judgment: { kind: ChunkKind.Conversation, injectionSignal: false } })).toEqual([ChunkKind.Conversation]);
  });

  it('adds manipulation-attempt when the literal injection signal fired, whatever kind the model gave', () => {
    expect(effectiveKindsOf({ judgment: { kind: ChunkKind.Conversation, injectionSignal: true } })).toEqual([
      ChunkKind.Conversation,
      ChunkKind.ManipulationAttempt,
    ]);
  });
});

describe('the winning judgment of a chunk', () => {
  const sample: ChunkJudgment = { ...JUDGMENT, kind: ChunkKind.Code, injectionSignal: false, stage: ChunkJudgmentStage.Sample };
  const full: ChunkJudgment = { ...JUDGMENT, kind: ChunkKind.Legal, injectionSignal: false, stage: ChunkJudgmentStage.Full };

  it('is the full judgment when it exists, otherwise the sample one', () => {
    expect(winningJudgmentOf({ judgments: [sample, full] })).toEqual(full);
    expect(winningJudgmentOf({ judgments: [sample] })).toEqual(sample);
    expect(winningJudgmentOf({ judgments: [] })).toBeNull();
  });
});

describe('short sources', () => {
  it('skips the sample stage when the source has no more chunks than the minimum', () => {
    expect(SAMPLE_STAGE_MIN_WINDOW_COUNT).toBe(4);
    expect(needsSampleStageOf({ windowCount: 3 })).toBe(false);
    expect(needsSampleStageOf({ windowCount: 4 })).toBe(true);
  });
});

describe('an edge with several origins', () => {
  it('is hidden only when every origin is ignored', () => {
    const ignoredOrigin = [ChunkKind.Code];
    const readOrigin = [ChunkKind.Conversation];
    expect(isEdgeHidden({ originsEffectiveKinds: [ignoredOrigin, ignoredOrigin], ignoredKinds: DEFAULT_IGNORED_CHUNK_KINDS })).toBe(true);
    expect(isEdgeHidden({ originsEffectiveKinds: [ignoredOrigin, readOrigin], ignoredKinds: DEFAULT_IGNORED_CHUNK_KINDS })).toBe(false);
    expect(isEdgeHidden({ originsEffectiveKinds: [], ignoredKinds: DEFAULT_IGNORED_CHUNK_KINDS })).toBe(false);
  });

  it('counts an origin as ignored when any of its effective kinds is ignored', () => {
    const injectedConversation = [ChunkKind.Conversation, ChunkKind.ManipulationAttempt];
    expect(isEdgeHidden({ originsEffectiveKinds: [injectedConversation], ignoredKinds: [ChunkKind.ManipulationAttempt] })).toBe(true);
    expect(isEdgeHidden({ originsEffectiveKinds: [injectedConversation], ignoredKinds: [ChunkKind.Legal] })).toBe(false);
  });
});
