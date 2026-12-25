import { allKindsIgnored, injectionSignalOf, type ChunkKind } from './chunk-kind';
import { ChunkJudgmentStage, effectiveKindsOf, type ChunkJudgment } from './chunk-judgment';
import { screenedEdgesOf, type ProposedEdge } from './edge-extraction';
import { acceptedEdgesOf } from './edge-response';
import { EdgeRejectionReason, mergeRejectionsOf, type EdgeRejection } from './edge-extractor-port';
import { EDGE_CLIENT_ALL_UNGROUNDED_MINIMUM_EDGES } from './constants';

export enum SubmissionStatus {
  Accepted = 'Accepted',
  Refused = 'Refused',
}

export enum SubmissionRefusal {
  MissingWindow = 'A window of the source was not submitted',
  UnknownWindow = 'A submitted window does not exist in the source',
  DuplicateWindow = 'A window was submitted more than once',
  IgnoredKindWithEdges = 'A window of an ignored kind takes no edges',
  AllEdgesUngrounded = 'Every edge of the submission is ungrounded in its window, so nothing is saved',
}

export type SubmissionWindow = { windowIndex: number; window: string; windowSha256: string };

export type SubmittedWindow = { index: number; kind: ChunkKind; edges: unknown[] };

type SubmittedChunk = { windowIndex: number; windowSha256: string; edges: ProposedEdge[] };

export type SubmissionOutcome =
  | { status: SubmissionStatus.Refused; refusal: SubmissionRefusal }
  | {
      status: SubmissionStatus.Accepted;
      isAllIgnored: boolean;
      judgments: ChunkJudgment[];
      chunks: SubmittedChunk[];
      rejections: EdgeRejection[];
    };

type PairedWindow = { window: SubmissionWindow; submission: SubmittedWindow; isVisible: boolean };

function isVisibleOf({ kind, text, ignoredKinds }: { kind: ChunkKind; text: string; ignoredKinds: ChunkKind[] }): boolean {
  const kinds = effectiveKindsOf({ judgment: { kind, injectionSignal: injectionSignalOf({ text }) } });
  return !allKindsIgnored({ kinds, ignoredKinds });
}

function refusalOf({
  windows,
  submitted,
  ignoredKinds,
}: {
  windows: SubmissionWindow[];
  submitted: SubmittedWindow[];
  ignoredKinds: ChunkKind[];
}): SubmissionRefusal | null {
  const submittedIndexes = submitted.map(({ index }) => index);
  const windowIndexes = windows.map(({ windowIndex }) => windowIndex);
  if (new Set(submittedIndexes).size !== submittedIndexes.length) return SubmissionRefusal.DuplicateWindow;
  if (submittedIndexes.some((index) => !windowIndexes.includes(index))) return SubmissionRefusal.UnknownWindow;
  if (windowIndexes.some((index) => !submittedIndexes.includes(index))) return SubmissionRefusal.MissingWindow;
  const ignoredWithEdges = windows.some((window) => {
    const submission = submitted.find(({ index }) => index === window.windowIndex);
    return (
      submission !== undefined && submission.edges.length > 0 && !isVisibleOf({ kind: submission.kind, text: window.window, ignoredKinds })
    );
  });
  return ignoredWithEdges ? SubmissionRefusal.IgnoredKindWithEdges : null;
}

export function submittedWindowsOf({
  sourceId,
  windows,
  submitted,
  ignoredKinds,
  model,
  judgePromptVersion,
  extractionPromptVersion,
  judgedAt,
}: {
  sourceId: string;
  windows: SubmissionWindow[];
  submitted: SubmittedWindow[];
  ignoredKinds: ChunkKind[];
  model: string;
  judgePromptVersion: string;
  extractionPromptVersion: string;
  judgedAt: string;
}): SubmissionOutcome {
  const refusal = refusalOf({ windows, submitted, ignoredKinds });
  if (refusal !== null) return { status: SubmissionStatus.Refused, refusal };
  const paired: PairedWindow[] = windows.flatMap((window) => {
    const submission = submitted.find(({ index }) => index === window.windowIndex);
    if (submission === undefined) return [];
    return [{ window, submission, isVisible: isVisibleOf({ kind: submission.kind, text: window.window, ignoredKinds }) }];
  });
  const judgmentOf = ({ window, submission }: PairedWindow, stage: ChunkJudgmentStage, promptVersion: string): ChunkJudgment => ({
    sourceId,
    windowIndex: window.windowIndex,
    windowSha256: window.windowSha256,
    kind: submission.kind,
    injectionSignal: injectionSignalOf({ text: window.window }),
    stage,
    model,
    promptVersion,
    judgedAt,
  });
  const visible = paired.filter(({ isVisible }) => isVisible);
  const screened = visible.map((pair) => {
    const accepted = acceptedEdgesOf({ rawEdges: pair.submission.edges });
    const grounded = screenedEdgesOf({ edges: accepted.edges, window: pair.window.window });
    return {
      windowIndex: pair.window.windowIndex,
      windowSha256: pair.window.windowSha256,
      edges: grounded.edges,
      rejections: [...accepted.rejections, ...grounded.rejections],
    };
  });
  const rejections = mergeRejectionsOf({ rejections: screened.flatMap(({ rejections }) => rejections) });
  const keptEdgeCount = screened.reduce((total, { edges }) => total + edges.length, 0);
  const ungroundedCount = rejections.reduce((total, rejection) => total + rejection.count, 0);
  const isAllUngrounded = rejections.every(({ reason }) => reason === EdgeRejectionReason.Ungrounded);
  if (keptEdgeCount === 0 && isAllUngrounded && ungroundedCount > EDGE_CLIENT_ALL_UNGROUNDED_MINIMUM_EDGES)
    return { status: SubmissionStatus.Refused, refusal: SubmissionRefusal.AllEdgesUngrounded };
  return {
    status: SubmissionStatus.Accepted,
    isAllIgnored: visible.length === 0,
    judgments: [
      ...paired.map((pair) => judgmentOf(pair, ChunkJudgmentStage.Sample, judgePromptVersion)),
      ...visible.map((pair) => judgmentOf(pair, ChunkJudgmentStage.Full, extractionPromptVersion)),
    ],
    chunks: screened.map(({ windowIndex, windowSha256, edges }) => ({ windowIndex, windowSha256, edges })),
    rejections,
  };
}
