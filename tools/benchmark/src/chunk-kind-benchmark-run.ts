import { z } from 'zod';
import {
  CHUNK_EDGE_RESPONSE_JSON_SCHEMA,
  CHUNK_KIND_RESPONSE_JSON_SCHEMA,
  ChunkKind,
  SymlinkPolicy,
  VerificationLanguage,
  chunkEdgePromptOf,
  chunkKindPromptOf,
  type FileSystem,
} from '@akasha/core';
import { type Budget, loadBudget, recordSpend, requireBalance } from './budget';
import { readTextOrNull, writeText } from './file-text';
import { type ChunkKindCorpusRow, type ChunkPrediction, chunkKindSummaryOf, judgeAgreementOf } from './chunk-kind-summary';
import { JSON_INDENT, MODEL_SAFETY_MARGIN_USD, MODEL_SPEND_CAP_USD } from './constants';
import { durationRecordingFetcherOf, nodeFetcher } from './adapters/node-adapters';
import type { ChunkEdgeExtractorPort, ChunkKindJudgePort } from './chunk-kind-port';
import {
  CHUNK_KIND_ANSWER_KEY_PATH,
  CHUNK_KIND_CORPUS_PATH,
  CHUNK_KIND_EXTRACTOR_PREDICTIONS_PATH,
  CHUNK_KIND_PREDICTIONS_PATH,
  MODEL_SPEND_PATH,
} from './paths';

enum RunMode {
  Judge = 'judge',
  Extract = 'extract',
  Report = 'report',
}

const CHUNK_JUDGE_ESTIMATE_USD = 0.0001;
const CHUNK_EXTRACT_ESTIMATE_USD = 0.0002;
const EXTRACT_LANGUAGE = VerificationLanguage.Portuguese;
const NO_COST = 0;
const NO_EDGES = 0;

const corpusSchema = z.array(
  z.object({ id: z.string(), sourceId: z.string(), windowIndex: z.number().int().nonnegative(), text: z.string() }),
);
const answerKeySchema = z.array(z.object({ id: z.string(), kind: z.enum(ChunkKind) }));
const predictionSchema = z.object({
  id: z.string(),
  kind: z.enum(ChunkKind).nullable(),
  costUsd: z.number().nonnegative(),
  latencyMs: z.number().nonnegative(),
  failureReason: z.string().nullable(),
});
const predictionsSchema = z.array(predictionSchema);
const extractorPredictionsSchema = z.array(predictionSchema.extend({ edgeCount: z.number().int().nonnegative() }));

type ExtractorPrediction = ChunkPrediction & { edgeCount: number };

async function loadCorpus({ fileSystem }: { fileSystem: FileSystem }): Promise<ChunkKindCorpusRow[]> {
  const corpus = corpusSchema.parse(
    JSON.parse(await fileSystem.readText({ path: CHUNK_KIND_CORPUS_PATH, symlinkPolicy: SymlinkPolicy.Follow })),
  );
  const kindById = new Map(
    answerKeySchema
      .parse(JSON.parse(await fileSystem.readText({ path: CHUNK_KIND_ANSWER_KEY_PATH, symlinkPolicy: SymlinkPolicy.Follow })))
      .map((entry) => [entry.id, entry.kind]),
  );
  return corpus.map((row) => {
    const kind = kindById.get(row.id);
    if (kind === undefined) throw new Error(`No answer key for chunk ${row.id}`);
    return { ...row, kind };
  });
}

async function loadPredictions({ fileSystem }: { fileSystem: FileSystem }): Promise<ChunkPrediction[]> {
  const text = await readTextOrNull({ fileSystem, path: CHUNK_KIND_PREDICTIONS_PATH });
  if (text === null) throw new Error('No predictions file: run the judge mode first');
  return predictionsSchema.parse(JSON.parse(text));
}

function sumOf({ values }: { values: number[] }): number {
  return values.reduce((total, value) => total + value, NO_COST);
}

type ChunkKindJudgeFactory = ({ fetcher }: { fetcher: typeof fetch }) => ChunkKindJudgePort;
type ChunkEdgeExtractorFactory = ({ fetcher }: { fetcher: typeof fetch }) => ChunkEdgeExtractorPort;

async function budgetOf({ fileSystem }: { fileSystem: FileSystem }): Promise<Budget> {
  return loadBudget({ fileSystem, path: MODEL_SPEND_PATH, capUsd: MODEL_SPEND_CAP_USD, marginUsd: MODEL_SAFETY_MARGIN_USD });
}

async function judgeCorpus({
  corpus,
  budget,
  judgeOf,
}: {
  corpus: ChunkKindCorpusRow[];
  budget: Budget;
  judgeOf: ChunkKindJudgeFactory;
}): Promise<ChunkPrediction[]> {
  const durations: number[] = [];
  const fetcher = durationRecordingFetcherOf({ fetcher: nodeFetcher(), durations });
  const judge = judgeOf({ fetcher });
  return corpus.reduce<Promise<ChunkPrediction[]>>(async (previous, row) => {
    const predictions = await previous;
    requireBalance({ budget, estimateUsd: CHUNK_JUDGE_ESTIMATE_USD });
    const durationsBefore = durations.length;
    const outcome = await judge.judge({
      text: row.text,
      instructions: chunkKindPromptOf(),
      responseSchema: CHUNK_KIND_RESPONSE_JSON_SCHEMA,
    });
    const latencyMs = sumOf({ values: durations.slice(durationsBefore) });
    if ('reason' in outcome) {
      return [...predictions, { id: row.id, kind: null, costUsd: NO_COST, latencyMs, failureReason: outcome.reason }];
    }
    await recordSpend({ budget, costUsd: outcome.costUsd });
    return [...predictions, { id: row.id, kind: outcome.kind, costUsd: outcome.costUsd, latencyMs, failureReason: null }];
  }, Promise.resolve([]));
}

async function extractCorpus({
  corpus,
  budget,
  extractorOf,
}: {
  corpus: ChunkKindCorpusRow[];
  budget: Budget;
  extractorOf: ChunkEdgeExtractorFactory;
}): Promise<ExtractorPrediction[]> {
  const durations: number[] = [];
  const fetcher = durationRecordingFetcherOf({ fetcher: nodeFetcher(), durations });
  const extractor = extractorOf({ fetcher });
  return corpus.reduce<Promise<ExtractorPrediction[]>>(async (previous, row) => {
    const predictions = await previous;
    requireBalance({ budget, estimateUsd: CHUNK_EXTRACT_ESTIMATE_USD });
    const durationsBefore = durations.length;
    const outcome = await extractor.extract({
      text: row.text,
      language: EXTRACT_LANGUAGE,
      instructions: chunkEdgePromptOf(),
      responseSchema: CHUNK_EDGE_RESPONSE_JSON_SCHEMA,
    });
    const latencyMs = sumOf({ values: durations.slice(durationsBefore) });
    if ('reason' in outcome) {
      return [...predictions, { id: row.id, kind: null, costUsd: NO_COST, latencyMs, failureReason: outcome.reason, edgeCount: NO_EDGES }];
    }
    await recordSpend({ budget, costUsd: outcome.costUsd });
    return [
      ...predictions,
      { id: row.id, kind: outcome.kind, costUsd: outcome.costUsd, latencyMs, failureReason: null, edgeCount: outcome.edges.length },
    ];
  }, Promise.resolve([]));
}

export async function runChunkKindBenchmarkReport({
  fileSystem,
  judgeOf,
  extractorOf,
}: {
  fileSystem: FileSystem;
  judgeOf: ChunkKindJudgeFactory;
  extractorOf: ChunkEdgeExtractorFactory;
}): Promise<void> {
  const mode = z.enum(RunMode).parse(process.argv[2]);
  const corpus = await loadCorpus({ fileSystem });
  if (mode === RunMode.Judge) {
    const predictions = await judgeCorpus({ corpus, budget: await budgetOf({ fileSystem }), judgeOf });
    await writeText({ fileSystem, path: CHUNK_KIND_PREDICTIONS_PATH, text: `${JSON.stringify(predictions, null, JSON_INDENT)}\n` });
  }
  if (mode === RunMode.Extract) {
    const judgePredictions = await loadPredictions({ fileSystem });
    const extractorPredictions = await extractCorpus({ corpus, budget: await budgetOf({ fileSystem }), extractorOf });
    await writeText({
      fileSystem,
      path: CHUNK_KIND_EXTRACTOR_PREDICTIONS_PATH,
      text: `${JSON.stringify(extractorPredictions, null, JSON_INDENT)}\n`,
    });
    const summary = {
      ...chunkKindSummaryOf({ corpus, predictions: extractorPredictions }),
      edgeCount: sumOf({ values: extractorPredictions.map((prediction) => prediction.edgeCount) }),
      judgeAgreement: judgeAgreementOf({ judgePredictions, extractorPredictions }),
    };
    process.stdout.write(`${JSON.stringify(summary, null, JSON_INDENT)}\n`);
    return;
  }
  const summary = chunkKindSummaryOf({ corpus, predictions: await loadPredictions({ fileSystem }) });
  process.stdout.write(`${JSON.stringify(summary, null, JSON_INDENT)}\n`);
}
