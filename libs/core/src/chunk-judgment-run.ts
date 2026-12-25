import { allKindsIgnored, injectionSignalOf, type ChunkKind } from './chunk-kind';
import { ChunkJudgmentStage, effectiveKindsOf, type ChunkJudgment, type ChunkJudgmentRepository } from './chunk-judgment';
import { redactedTextOf, screenedEdgesOf, splitWindowOf, textWindowsOf, type ProposedEdge } from './edge-extraction';
import { EDGE_SPLIT_MAX_DEPTH } from './constants';
import { chunkEdgePromptOf, chunkKindPromptOf } from './prompts/edge-extraction.prompt';
import { CHUNK_EDGE_RESPONSE_JSON_SCHEMA, CHUNK_KIND_RESPONSE_JSON_SCHEMA } from './edge-response-json-schemas';
import {
  EdgeExtractionFailureReason,
  isEdgeExtractionFailure,
  mergeRejectionsOf,
  type ChunkEdgeExtractor,
  type ChunkJudgmentIdentity,
  type ChunkKindJudge,
  type EdgeExtractionFailure,
  type EdgeRejection,
} from './edge-extractor-port';
import type { VerificationLanguage } from './verification-language';

export enum ChunkRunStatus {
  Judged = 'Judged',
  JudgedSkipped = 'JudgedSkipped',
  Failed = 'Failed',
}

type JudgedChunk = { windowIndex: number; edges: ProposedEdge[]; judgment: ChunkJudgment };

export type ChunkRunOutcome =
  | { status: ChunkRunStatus.Judged; chunks: JudgedChunk[]; newJudgments: ChunkJudgment[]; rejections: EdgeRejection[]; costUsd: number }
  | {
      status: ChunkRunStatus.JudgedSkipped;
      chunks: JudgedChunk[];
      newJudgments: ChunkJudgment[];
      rejections: EdgeRejection[];
      costUsd: number;
    }
  | {
      status: ChunkRunStatus.Failed;
      reason: EdgeExtractionFailureReason;
      invalidPath: string | null;
      chunks: JudgedChunk[];
      newJudgments: ChunkJudgment[];
      rejections: EdgeRejection[];
      costUsd: number | null;
    };

type ChunkCandidate = { windowIndex: number; window: string; windowSha256: string };

type ChunkJudgmentStep = { judgment: ChunkJudgment; edges: ProposedEdge[]; rejections: EdgeRejection[]; costUsd: number; isNew: boolean };

type ChunkStep = ChunkJudgmentStep | EdgeExtractionFailure;

function isStepFailure(step: ChunkStep): step is EdgeExtractionFailure {
  return 'reason' in step;
}

function isStepJudgment(step: ChunkStep): step is ChunkJudgmentStep {
  return !isStepFailure(step);
}

function costOf({ steps }: { steps: { costUsd: number | null }[] }): number | null {
  const costs = steps.map(({ costUsd }) => costUsd);
  const knownCosts = costs.filter((cost): cost is number => cost !== null);
  if (knownCosts.length !== costs.length) return null;
  return knownCosts.reduce((total, cost) => total + cost, 0);
}

function totalCostOf({ steps }: { steps: { costUsd: number }[] }): number {
  return steps.reduce((total, step) => total + step.costUsd, 0);
}

type ScreenedWindow = { kind: ChunkKind; edges: ProposedEdge[]; rejections: EdgeRejection[]; costUsd: number };

function judgedChunksOf({ extractionSteps }: { extractionSteps: ChunkStep[] }): JudgedChunk[] {
  return extractionSteps
    .filter(isStepJudgment)
    .filter((step) => step.isNew)
    .map((step) => ({ windowIndex: step.judgment.windowIndex, edges: step.edges, judgment: step.judgment }));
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
  judge,
  judgeIdentity,
  extractor,
  extractionIdentity,
}: {
  sourceId: string;
  text: string;
  language: VerificationLanguage;
  judgedAt: string;
  ignoredKinds: ChunkKind[];
  judgments: ChunkJudgmentRepository;
  windowSha256Of: ({ text }: { text: string }) => Promise<string>;
  judge: ChunkKindJudge;
  judgeIdentity: ChunkJudgmentIdentity;
  extractor: ChunkEdgeExtractor;
  extractionIdentity: ChunkJudgmentIdentity;
}): Promise<ChunkRunOutcome> {
  const windows = textWindowsOf({ text: redactedTextOf({ text }) });
  const chunks: ChunkCandidate[] = await Promise.all(
    windows.map(async (window, windowIndex) => ({ windowIndex, window, windowSha256: await windowSha256Of({ text: window }) })),
  );

  const judgeChunk = async ({ chunk }: { chunk: ChunkCandidate }): Promise<ChunkStep> => {
    const key = {
      sourceId,
      windowIndex: chunk.windowIndex,
      windowSha256: chunk.windowSha256,
      promptVersion: judgeIdentity.promptVersion,
      stage: ChunkJudgmentStage.Sample,
    };
    const stored = await judgments.find(key);
    if (stored !== null) return { judgment: stored, edges: [], rejections: [], costUsd: 0, isNew: false };
    const result = await judge.judge({
      text: chunk.window,
      instructions: chunkKindPromptOf(),
      responseSchema: CHUNK_KIND_RESPONSE_JSON_SCHEMA,
    });
    if (isEdgeExtractionFailure(result)) return result;
    return {
      judgment: {
        ...key,
        kind: result.kind,
        injectionSignal: injectionSignalOf({ text: chunk.window }),
        model: judgeIdentity.model,
        judgedAt,
      },
      edges: [],
      rejections: [],
      costUsd: result.costUsd,
      isNew: true,
    };
  };

  const extractWindow = async ({ window, depth }: { window: string; depth: number }): Promise<ScreenedWindow | EdgeExtractionFailure> => {
    const result = await extractor.extract({
      text: window,
      language,
      instructions: chunkEdgePromptOf(),
      responseSchema: CHUNK_EDGE_RESPONSE_JSON_SCHEMA,
    });
    if (!isEdgeExtractionFailure(result)) {
      const screened = screenedEdgesOf({ edges: result.edges, window });
      return {
        kind: result.kind,
        edges: screened.edges,
        rejections: [...result.rejections, ...screened.rejections],
        costUsd: result.costUsd,
      };
    }
    const canSplit = result.reason === EdgeExtractionFailureReason.Truncated && depth < EDGE_SPLIT_MAX_DEPTH;
    if (!canSplit) return result;
    return extractSplitOf({ window, depth, truncated: result });
  };

  const extractSplitOf = async ({
    window,
    depth,
    truncated,
  }: {
    window: string;
    depth: number;
    truncated: EdgeExtractionFailure;
  }): Promise<ScreenedWindow | EdgeExtractionFailure> => {
    if (truncated.costUsd === null) return truncated;
    const [firstText, secondText] = splitWindowOf({ text: window });
    const [first, second] = await Promise.all([
      extractWindow({ window: firstText, depth: depth + 1 }),
      extractWindow({ window: secondText, depth: depth + 1 }),
    ]);
    if (isEdgeExtractionFailure(first)) return { ...first, costUsd: costOf({ steps: [truncated, first, second] }) };
    if (isEdgeExtractionFailure(second)) return { ...second, costUsd: costOf({ steps: [truncated, first, second] }) };
    return {
      kind: first.kind,
      edges: [...first.edges, ...second.edges],
      rejections: [...first.rejections, ...second.rejections],
      costUsd: truncated.costUsd + totalCostOf({ steps: [first, second] }),
    };
  };

  const extractChunk = async ({ chunk }: { chunk: ChunkCandidate }): Promise<ChunkStep> => {
    const key = {
      sourceId,
      windowIndex: chunk.windowIndex,
      windowSha256: chunk.windowSha256,
      promptVersion: extractionIdentity.promptVersion,
      stage: ChunkJudgmentStage.Full,
    };
    const stored = await judgments.find(key);
    if (stored !== null) return { judgment: stored, edges: [], rejections: [], costUsd: 0, isNew: false };
    const result = await extractWindow({ window: chunk.window, depth: 0 });
    if (isEdgeExtractionFailure(result)) return result;
    return {
      judgment: {
        ...key,
        kind: result.kind,
        injectionSignal: injectionSignalOf({ text: chunk.window }),
        model: extractionIdentity.model,
        judgedAt,
      },
      edges: result.edges,
      rejections: result.rejections,
      costUsd: result.costUsd,
      isNew: true,
    };
  };

  const judged = await Promise.all(chunks.map(async (chunk) => ({ chunk, step: await judgeChunk({ chunk }) })));
  const judgeSteps = judged.map(({ step }) => step);
  const judgeFailure = judgeSteps.find(isStepFailure);
  if (judgeFailure !== undefined)
    return {
      status: ChunkRunStatus.Failed,
      reason: judgeFailure.reason,
      invalidPath: judgeFailure.invalidPath,
      chunks: [],
      newJudgments: newJudgmentsOf({ steps: judgeSteps }),
      rejections: [],
      costUsd: costOf({ steps: judgeSteps }),
    };

  const visibleChunks = judged
    .filter(({ step }) => isStepJudgment(step) && !allKindsIgnored({ kinds: effectiveKindsOf({ judgment: step.judgment }), ignoredKinds }))
    .map(({ chunk }) => chunk);
  const judgeCostUsd = totalCostOf({ steps: judgeSteps.filter(isStepJudgment) });
  if (visibleChunks.length === 0)
    return {
      status: ChunkRunStatus.JudgedSkipped,
      chunks: [],
      newJudgments: newJudgmentsOf({ steps: judgeSteps }),
      rejections: [],
      costUsd: judgeCostUsd,
    };

  const extractionSteps = await Promise.all(visibleChunks.map((chunk) => extractChunk({ chunk })));
  const newJudgments = [...newJudgmentsOf({ steps: judgeSteps }), ...newJudgmentsOf({ steps: extractionSteps })];
  const failureCostUsd = costOf({ steps: [...judgeSteps, ...extractionSteps] });
  const extractionFailure = extractionSteps.find(isStepFailure);
  if (extractionFailure !== undefined)
    return {
      status: ChunkRunStatus.Failed,
      reason: extractionFailure.reason,
      invalidPath: extractionFailure.invalidPath,
      chunks: judgedChunksOf({ extractionSteps }),
      newJudgments,
      rejections: mergeRejectionsOf({ rejections: extractionSteps.filter(isStepJudgment).flatMap((step) => step.rejections) }),
      costUsd: failureCostUsd,
    };
  return {
    status: ChunkRunStatus.Judged,
    chunks: judgedChunksOf({ extractionSteps }),
    newJudgments,
    rejections: mergeRejectionsOf({ rejections: extractionSteps.filter(isStepJudgment).flatMap((step) => step.rejections) }),
    costUsd: judgeCostUsd + totalCostOf({ steps: extractionSteps.filter(isStepJudgment) }),
  };
}
