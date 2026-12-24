import { redactedTextOf, keptEdgesOf, textWindowsOf } from './edge-extraction';
import type { ProposedEdge } from './edge-extraction';
import { EdgeExtractionFailureReason, isEdgeExtractionFailure } from './edge-extractor-port';
import type { EdgeExtraction, EdgeExtractionFailure, EdgeExtractor } from './edge-extractor-port';
import { normalizeText } from './text';
import type { VerificationLanguage } from './verification-language';

export enum EdgeRunStatus {
  Extracted = 'Extracted',
  Failed = 'Failed',
}

export type EdgeRunOutcome =
  | { status: EdgeRunStatus.Extracted; edges: ProposedEdge[]; costUsd: number }
  | { status: EdgeRunStatus.Failed; reason: EdgeExtractionFailureReason };

function isInvalidResponse({ result }: { result: EdgeExtraction | EdgeExtractionFailure }): boolean {
  return isEdgeExtractionFailure(result) && result.reason === EdgeExtractionFailureReason.InvalidResponse;
}

async function extractWindowOf({
  extractor,
  window,
  language,
}: {
  extractor: EdgeExtractor;
  window: string;
  language: VerificationLanguage;
}): Promise<EdgeExtraction | EdgeExtractionFailure> {
  const firstResult = await extractor.extract({ text: window, language });
  if (!isInvalidResponse({ result: firstResult })) return firstResult;
  const retryResult = await extractor.extract({ text: window, language });
  return { ...retryResult, costUsd: retryResult.costUsd + firstResult.costUsd };
}

function groundedEdgesOf({ window, result }: { window: string; result: EdgeExtraction | EdgeExtractionFailure }): ProposedEdge[] {
  if (isEdgeExtractionFailure(result)) return [];
  return keptEdgesOf({ edges: result.edges, window });
}

function costOf({ result }: { result: EdgeExtraction | EdgeExtractionFailure }): number {
  return result.costUsd;
}

function edgeKeyOf({ edge }: { edge: ProposedEdge }): string {
  return [edge.from, edge.relation, edge.to].map((part) => normalizeText({ text: part })).join('|');
}

function uniqueEdgesOf({ edges }: { edges: ProposedEdge[] }): ProposedEdge[] {
  return edges.filter((edge, index) => edges.findIndex((other) => edgeKeyOf({ edge: other }) === edgeKeyOf({ edge })) === index);
}

export async function extractEdgesOf({
  extractor,
  text,
  language,
}: {
  extractor: EdgeExtractor;
  text: string;
  language: VerificationLanguage;
}): Promise<EdgeRunOutcome> {
  const windows = textWindowsOf({ text: redactedTextOf({ text }) });
  const windowResults = await Promise.all(
    windows.map(async (window) => ({ window, result: await extractWindowOf({ extractor, window, language }) })),
  );
  const failures = windowResults
    .map(({ result }) => result)
    .filter((result): result is EdgeExtractionFailure => isEdgeExtractionFailure(result));
  const [firstFailure] = failures;
  if (firstFailure !== undefined) return { status: EdgeRunStatus.Failed, reason: firstFailure.reason };
  return {
    status: EdgeRunStatus.Extracted,
    edges: uniqueEdgesOf({ edges: windowResults.flatMap(groundedEdgesOf) }),
    costUsd: windowResults.reduce((total, windowResult) => total + costOf({ result: windowResult.result }), 0),
  };
}
