import { describe, expect, it } from 'vitest';
import { ChunkKind } from './chunk-kind';
import { ChunkJudgmentStage } from './chunk-judgment';
import { EdgeConfidence } from './graph-enums';
import { RelationKind } from './contract';
import { EdgeRejectionReason } from './edge-extractor-port';
import { SubmissionRefusal, SubmissionStatus, submittedWindowsOf } from './client-edge-submission';
import { EDGE_CLIENT_ALL_UNGROUNDED_MINIMUM_EDGES } from './constants';

const SOURCE_ID = 'source-client';
const MODEL = 'client-model';
const JUDGE_PROMPT_VERSION = 'judge-v1';
const EXTRACTION_PROMPT_VERSION = 'extract-v3';
const JUDGED_AT = '2026-12-24T10:00:00.000Z';
const SPOUSE_WINDOW = 'Helena é sócia da Brisa Tecnologia desde 2024';
const CODE_WINDOW = 'export const x = 1';
const SPOUSE_EDGE = {
  from: 'Helena',
  relation: RelationKind.MemberOf,
  label: 'member_of',
  to: 'Brisa Tecnologia',
  evidence: 'sócia da Brisa Tecnologia',
  validFrom: null,
  confidence: EdgeConfidence.Explicit,
};
const UNGROUNDED_EDGE = { ...SPOUSE_EDGE, evidence: 'palavra que não existe' };

function windowOf({ windowIndex, window }: { windowIndex: number; window: string }) {
  return { windowIndex, window, windowSha256: `sha-${windowIndex}` };
}

function submissionOf({
  windows,
  submitted,
  ignoredKinds = [],
}: {
  windows: ReturnType<typeof windowOf>[];
  submitted: { index: number; kind: ChunkKind; edges: unknown[] }[];
  ignoredKinds?: ChunkKind[];
}) {
  return submittedWindowsOf({
    sourceId: SOURCE_ID,
    windows,
    submitted: submitted.map(({ index, kind, edges }) => ({ index, kind, edges })),
    ignoredKinds,
    model: MODEL,
    judgePromptVersion: JUDGE_PROMPT_VERSION,
    extractionPromptVersion: EXTRACTION_PROMPT_VERSION,
    judgedAt: JUDGED_AT,
  });
}

describe('client edge submission', () => {
  it('refuses a submission that leaves a window out', () => {
    const outcome = submissionOf({
      windows: [windowOf({ windowIndex: 0, window: SPOUSE_WINDOW }), windowOf({ windowIndex: 1, window: CODE_WINDOW })],
      submitted: [{ index: 0, kind: ChunkKind.PersonalNote, edges: [SPOUSE_EDGE] }],
    });
    expect(outcome).toEqual({ status: SubmissionStatus.Refused, refusal: SubmissionRefusal.MissingWindow });
  });

  it('refuses a window that the source does not have', () => {
    const outcome = submissionOf({
      windows: [windowOf({ windowIndex: 0, window: SPOUSE_WINDOW })],
      submitted: [
        { index: 0, kind: ChunkKind.PersonalNote, edges: [] },
        { index: 5, kind: ChunkKind.Code, edges: [] },
      ],
    });
    expect(outcome).toEqual({ status: SubmissionStatus.Refused, refusal: SubmissionRefusal.UnknownWindow });
  });

  it('refuses a window submitted twice', () => {
    const outcome = submissionOf({
      windows: [windowOf({ windowIndex: 0, window: SPOUSE_WINDOW })],
      submitted: [
        { index: 0, kind: ChunkKind.PersonalNote, edges: [] },
        { index: 0, kind: ChunkKind.PersonalNote, edges: [] },
      ],
    });
    expect(outcome).toEqual({ status: SubmissionStatus.Refused, refusal: SubmissionRefusal.DuplicateWindow });
  });

  it('refuses edges on a window of an ignored kind', () => {
    const outcome = submissionOf({
      windows: [windowOf({ windowIndex: 0, window: SPOUSE_WINDOW })],
      submitted: [{ index: 0, kind: ChunkKind.Code, edges: [SPOUSE_EDGE] }],
      ignoredKinds: [ChunkKind.Code],
    });
    expect(outcome).toEqual({ status: SubmissionStatus.Refused, refusal: SubmissionRefusal.IgnoredKindWithEdges });
  });

  it('saves the sample judgment of every window and the full judgment of the visible ones with their grounded edges', () => {
    const outcome = submissionOf({
      windows: [windowOf({ windowIndex: 0, window: SPOUSE_WINDOW }), windowOf({ windowIndex: 1, window: CODE_WINDOW })],
      submitted: [
        { index: 0, kind: ChunkKind.PersonalNote, edges: [SPOUSE_EDGE] },
        { index: 1, kind: ChunkKind.Code, edges: [] },
      ],
      ignoredKinds: [ChunkKind.Code],
    });
    expect(outcome).toEqual({
      status: SubmissionStatus.Accepted,
      isAllIgnored: false,
      judgments: [
        {
          sourceId: SOURCE_ID,
          windowIndex: 0,
          windowSha256: 'sha-0',
          kind: ChunkKind.PersonalNote,
          injectionSignal: false,
          stage: ChunkJudgmentStage.Sample,
          model: MODEL,
          promptVersion: JUDGE_PROMPT_VERSION,
          judgedAt: JUDGED_AT,
        },
        {
          sourceId: SOURCE_ID,
          windowIndex: 1,
          windowSha256: 'sha-1',
          kind: ChunkKind.Code,
          injectionSignal: false,
          stage: ChunkJudgmentStage.Sample,
          model: MODEL,
          promptVersion: JUDGE_PROMPT_VERSION,
          judgedAt: JUDGED_AT,
        },
        {
          sourceId: SOURCE_ID,
          windowIndex: 0,
          windowSha256: 'sha-0',
          kind: ChunkKind.PersonalNote,
          injectionSignal: false,
          stage: ChunkJudgmentStage.Full,
          model: MODEL,
          promptVersion: EXTRACTION_PROMPT_VERSION,
          judgedAt: JUDGED_AT,
        },
      ],
      chunks: [{ windowIndex: 0, windowSha256: 'sha-0', edges: [SPOUSE_EDGE] }],
      rejections: [],
    });
  });

  it('counts an edge its window does not ground as rejected, and keeps the grounded ones', () => {
    const outcome = submissionOf({
      windows: [windowOf({ windowIndex: 0, window: SPOUSE_WINDOW })],
      submitted: [{ index: 0, kind: ChunkKind.PersonalNote, edges: [SPOUSE_EDGE, UNGROUNDED_EDGE] }],
    });
    expect(outcome).toMatchObject({
      status: SubmissionStatus.Accepted,
      chunks: [{ windowIndex: 0, edges: [SPOUSE_EDGE] }],
      rejections: [{ reason: EdgeRejectionReason.Ungrounded, count: 1 }],
    });
  });

  it('counts an edge that does not parse as rejected', () => {
    const outcome = submissionOf({
      windows: [windowOf({ windowIndex: 0, window: SPOUSE_WINDOW })],
      submitted: [{ index: 0, kind: ChunkKind.PersonalNote, edges: [{ from: 'Helena' }] }],
    });
    expect(outcome).toMatchObject({ status: SubmissionStatus.Accepted, chunks: [{ windowIndex: 0, edges: [] }] });
    expect(outcome).toHaveProperty('rejections', [expect.objectContaining({ count: 1 })]);
  });

  it('accepts a source whose windows are all of ignored kinds without any edge write', () => {
    const outcome = submissionOf({
      windows: [windowOf({ windowIndex: 0, window: CODE_WINDOW })],
      submitted: [{ index: 0, kind: ChunkKind.Code, edges: [] }],
      ignoredKinds: [ChunkKind.Code],
    });
    expect(outcome).toMatchObject({ status: SubmissionStatus.Accepted, isAllIgnored: true, chunks: [], rejections: [] });
    expect(outcome).toHaveProperty('judgments', [expect.objectContaining({ stage: ChunkJudgmentStage.Sample })]);
  });

  it('refuses a submission whose edges are all ungrounded when there are more than the minimum', () => {
    const edges = Array.from({ length: EDGE_CLIENT_ALL_UNGROUNDED_MINIMUM_EDGES + 1 }, () => UNGROUNDED_EDGE);
    const outcome = submissionOf({
      windows: [windowOf({ windowIndex: 0, window: SPOUSE_WINDOW })],
      submitted: [{ index: 0, kind: ChunkKind.PersonalNote, edges }],
    });
    expect(outcome).toEqual({ status: SubmissionStatus.Refused, refusal: SubmissionRefusal.AllEdgesUngrounded });
  });

  it('accepts an all-ungrounded submission of up to the minimum, and counts its edges as rejected', () => {
    const edges = Array.from({ length: EDGE_CLIENT_ALL_UNGROUNDED_MINIMUM_EDGES }, () => UNGROUNDED_EDGE);
    const outcome = submissionOf({
      windows: [windowOf({ windowIndex: 0, window: SPOUSE_WINDOW })],
      submitted: [{ index: 0, kind: ChunkKind.PersonalNote, edges }],
    });
    expect(outcome).toMatchObject({
      status: SubmissionStatus.Accepted,
      rejections: [{ reason: EdgeRejectionReason.Ungrounded, count: EDGE_CLIENT_ALL_UNGROUNDED_MINIMUM_EDGES }],
    });
  });
});
