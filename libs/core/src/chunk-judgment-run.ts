import { allSampleKindsIgnored, injectionSignalOf, judgmentSampleIndexesOf, needsSampleStageOf, type ChunkKind } from './chunk-kind';
import { ChunkJudgmentStage, effectiveKindsOf, type ChunkJudgment, type ChunkJudgmentRepository } from './chunk-judgment';
import { keptEdgesOf, redactedTextOf, textWindowsOf, type ProposedEdge } from './edge-extraction';
import {
  EdgeExtractionFailureReason,
  isEdgeExtractionFailure,
  type ChunkEdgeExtractor,
  type ChunkKindJudge,
  type EdgeExtractionFailure,
} from './edge-extractor-port';
import type { VerificationLanguage } from './verification-language';

export enum ChunkRunStatus {
  Judged = 'Judged',
  JudgedSkipped = 'JudgedSkipped',
  Failed = 'Failed',
}

export type JudgedChunk = { windowIndex: number; edges: ProposedEdge[]; judgment: ChunkJudgment };

export type ChunkRunOutcome =
  | { status: ChunkRunStatus.Judged; chunks: JudgedChunk[]; newJudgments: ChunkJudgment[]; costUsd: number }
  | { status: ChunkRunStatus.JudgedSkipped; newJudgments: ChunkJudgment[]; costUsd: number }
  | { status: ChunkRunStatus.Failed; reason: EdgeExtractionFailureReason; newJudgments: ChunkJudgment[]; costUsd: number };

export type ChunkJudgmentIdentity = { model: string; promptVersion: string };

type ChunkCandidate = { windowIndex: number; window: string; windowSha256: string };

type ChunkJudgmentStep = { judgment: ChunkJudgment; edges: ProposedEdge[]; costUsd: number; isNew: boolean };

type ChunkStep = ChunkJudgmentStep | EdgeExtractionFailure;

function isStepFailure(step: ChunkStep): step is EdgeExtractionFailure {
  return 'reason' in step;
}

function isStepJudgment(step: ChunkStep): step is ChunkJudgmentStep {
  return !isStepFailure(step);
}

function costOf({ steps }: { steps: ChunkStep[] }): number {
  return steps.reduce((total, step) => (isStepJudgment(step) ? total + step.costUsd : total), 0);
}

function newJudgmentsOf({ steps }: { steps: ChunkStep[] }): ChunkJudgment[] {
  return steps
    .filter(isStepJudgment)
    .filter((step) => step.isNew)
    .map((step) => step.judgment);
}

export async function judgeSourceChunksOf({
  sourceId,
  text,
  language,
  judgedAt,
  ignoredKinds,
  judgments,
  windowSha256Of,
  sampleJudge,
  sampleIdentity,
  extractor,
  fullIdentity,
}: {
  sourceId: string;
  text: string;
  language: VerificationLanguage;
  judgedAt: string;
  ignoredKinds: ChunkKind[];
  judgments: ChunkJudgmentRepository;
  windowSha256Of: ({ text }: { text: string }) => Promise<string>;
  sampleJudge: ChunkKindJudge;
  sampleIdentity: ChunkJudgmentIdentity;
  extractor: ChunkEdgeExtractor;
  fullIdentity: ChunkJudgmentIdentity;
}): Promise<ChunkRunOutcome> {
  const windows = textWindowsOf({ text: redactedTextOf({ text }) });
  const chunks: ChunkCandidate[] = await Promise.all(
    windows.map(async (window, windowIndex) => ({ windowIndex, window, windowSha256: await windowSha256Of({ text: window }) })),
  );

  const sampleChunkStep = async ({ chunk }: { chunk: ChunkCandidate }): Promise<ChunkStep> => {
    const key = {
      sourceId,
      windowIndex: chunk.windowIndex,
      windowSha256: chunk.windowSha256,
      promptVersion: sampleIdentity.promptVersion,
      stage: ChunkJudgmentStage.Sample,
    };
    const stored = await judgments.find(key);
    if (stored !== null) return { judgment: stored, edges: [], costUsd: 0, isNew: false };
    const result = await sampleJudge.judge({ text: chunk.window });
    if (isEdgeExtractionFailure(result)) return result;
    return {
      judgment: {
        ...key,
        kind: result.kind,
        injectionSignal: injectionSignalOf({ text: chunk.window }),
        model: sampleIdentity.model,
        judgedAt,
      },
      edges: [],
      costUsd: result.costUsd,
      isNew: true,
    };
  };

  const fullChunkStep = async ({ chunk }: { chunk: ChunkCandidate }): Promise<ChunkStep> => {
    const key = {
      sourceId,
      windowIndex: chunk.windowIndex,
      windowSha256: chunk.windowSha256,
      promptVersion: fullIdentity.promptVersion,
      stage: ChunkJudgmentStage.Full,
    };
    const stored = await judgments.find(key);
    if (stored !== null) return { judgment: stored, edges: [], costUsd: 0, isNew: false };
    const result = await extractor.extract({ text: chunk.window, language });
    if (isEdgeExtractionFailure(result)) return result;
    return {
      judgment: {
        ...key,
        kind: result.kind,
        injectionSignal: injectionSignalOf({ text: chunk.window }),
        model: fullIdentity.model,
        judgedAt,
      },
      edges: keptEdgesOf({ edges: result.edges, window: chunk.window }),
      costUsd: result.costUsd,
      isNew: true,
    };
  };

  const sampleIndexes = needsSampleStageOf({ windowCount: chunks.length }) ? judgmentSampleIndexesOf({ windowCount: chunks.length }) : [];
  const sampleSteps = await Promise.all(
    chunks.filter((chunk) => sampleIndexes.includes(chunk.windowIndex)).map((chunk) => sampleChunkStep({ chunk })),
  );
  const sampleFailure = sampleSteps.find(isStepFailure);
  if (sampleFailure !== undefined)
    return {
      status: ChunkRunStatus.Failed,
      reason: sampleFailure.reason,
      newJudgments: newJudgmentsOf({ steps: sampleSteps }),
      costUsd: costOf({ steps: sampleSteps }),
    };
  const sampleKinds = sampleSteps.filter(isStepJudgment).flatMap((step) => effectiveKindsOf({ judgment: step.judgment }));
  if (allSampleKindsIgnored({ kinds: sampleKinds, ignoredKinds }))
    return {
      status: ChunkRunStatus.JudgedSkipped,
      newJudgments: newJudgmentsOf({ steps: sampleSteps }),
      costUsd: costOf({ steps: sampleSteps }),
    };

  const fullSteps = await Promise.all(chunks.map((chunk) => fullChunkStep({ chunk })));
  const newJudgments = [...newJudgmentsOf({ steps: sampleSteps }), ...newJudgmentsOf({ steps: fullSteps })];
  const costUsd = costOf({ steps: sampleSteps }) + costOf({ steps: fullSteps });
  const fullFailure = fullSteps.find(isStepFailure);
  if (fullFailure !== undefined) return { status: ChunkRunStatus.Failed, reason: fullFailure.reason, newJudgments, costUsd };
  return {
    status: ChunkRunStatus.Judged,
    chunks: fullSteps
      .filter(isStepJudgment)
      .filter((step) => step.isNew)
      .map((step) => ({ windowIndex: step.judgment.windowIndex, edges: step.edges, judgment: step.judgment })),
    newJudgments,
    costUsd,
  };
}
