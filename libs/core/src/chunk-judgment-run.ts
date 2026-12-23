import { allSampleKindsIgnored, injectionSignalOf, judgmentSampleIndexesOf, needsSampleStageOf, type ChunkKind } from './chunk-kind';
import { ChunkJudgmentStage, effectiveKindsOf, type ChunkJudgment, type ChunkJudgmentRepository } from './chunk-judgment';
import { keptEdgesOf, redactedTextOf, textWindowsOf, type ProposedEdge } from './edge-extraction';
import {
  EdgeExtractionFailureReason,
  isEdgeExtractionFailure,
  type ChunkEdgeExtractor,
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
  | { status: ChunkRunStatus.Judged; chunks: JudgedChunk[]; costUsd: number }
  | { status: ChunkRunStatus.JudgedSkipped; costUsd: number }
  | { status: ChunkRunStatus.Failed; reason: EdgeExtractionFailureReason; costUsd: number };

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
  return steps.reduce((total, step) => (isStepFailure(step) ? total : total + step.costUsd), 0);
}

function judgmentsOf({ steps }: { steps: ChunkStep[] }): ChunkJudgment[] {
  return steps.filter(isStepJudgment).map((step) => step.judgment);
}

export async function judgeSourceChunksOf({
  sourceId,
  text,
  language,
  promptVersion,
  model,
  judgedAt,
  ignoredKinds,
  extractor,
  judgments,
  windowSha256Of,
}: {
  sourceId: string;
  text: string;
  language: VerificationLanguage;
  promptVersion: string;
  model: string;
  judgedAt: string;
  ignoredKinds: ChunkKind[];
  extractor: ChunkEdgeExtractor;
  judgments: ChunkJudgmentRepository;
  windowSha256Of: ({ text }: { text: string }) => Promise<string>;
}): Promise<ChunkRunOutcome> {
  const windows = textWindowsOf({ text: redactedTextOf({ text }) });
  const chunks: ChunkCandidate[] = await Promise.all(
    windows.map(async (window, windowIndex) => ({ windowIndex, window, windowSha256: await windowSha256Of({ text: window }) })),
  );

  const extractChunk = async ({ chunk, stage }: { chunk: ChunkCandidate; stage: ChunkJudgmentStage }): Promise<ChunkStep> => {
    const key = { sourceId, windowIndex: chunk.windowIndex, windowSha256: chunk.windowSha256, promptVersion, stage };
    const stored = await judgments.find(key);
    if (stored !== null) return { judgment: stored, edges: [], costUsd: 0, isNew: false };
    const result = await extractor.extract({ text: chunk.window, language });
    if (isEdgeExtractionFailure(result)) return result;
    return {
      judgment: {
        ...key,
        kind: result.kind,
        injectionSignal: injectionSignalOf({ text: chunk.window }),
        model,
        judgedAt,
      },
      edges: stage === ChunkJudgmentStage.Full ? keptEdgesOf({ edges: result.edges, window: chunk.window }) : [],
      costUsd: result.costUsd,
      isNew: true,
    };
  };

  const sampleIndexes = needsSampleStageOf({ windowCount: chunks.length }) ? judgmentSampleIndexesOf({ windowCount: chunks.length }) : [];
  const sampleSteps = await Promise.all(
    chunks
      .filter((chunk) => sampleIndexes.includes(chunk.windowIndex))
      .map((chunk) => extractChunk({ chunk, stage: ChunkJudgmentStage.Sample })),
  );
  const sampleCostUsd = costOf({ steps: sampleSteps });
  const sampleFailure = sampleSteps.find(isStepFailure);
  if (sampleFailure !== undefined) return { status: ChunkRunStatus.Failed, reason: sampleFailure.reason, costUsd: sampleCostUsd };
  await Promise.all(
    sampleSteps
      .filter(isStepJudgment)
      .filter((step) => step.isNew)
      .map((step) => judgments.save(step.judgment)),
  );
  const sampleKinds = judgmentsOf({ steps: sampleSteps }).flatMap((judgment) => effectiveKindsOf({ judgment }));
  if (allSampleKindsIgnored({ kinds: sampleKinds, ignoredKinds })) return { status: ChunkRunStatus.JudgedSkipped, costUsd: sampleCostUsd };

  const fullSteps = await Promise.all(chunks.map((chunk) => extractChunk({ chunk, stage: ChunkJudgmentStage.Full })));
  const fullCostUsd = sampleCostUsd + costOf({ steps: fullSteps });
  const fullFailure = fullSteps.find(isStepFailure);
  if (fullFailure !== undefined) return { status: ChunkRunStatus.Failed, reason: fullFailure.reason, costUsd: fullCostUsd };
  const fullJudgmentSteps = fullSteps.filter(isStepJudgment);
  return {
    status: ChunkRunStatus.Judged,
    chunks: fullJudgmentSteps
      .filter((step) => step.isNew)
      .map((step) => ({ windowIndex: step.judgment.windowIndex, edges: step.edges, judgment: step.judgment })),
    costUsd: fullCostUsd,
  };
}
