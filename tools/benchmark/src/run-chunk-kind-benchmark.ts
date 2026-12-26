import { z } from 'zod';
import {
  CHUNK_EDGE_RESPONSE_JSON_SCHEMA,
  CHUNK_KIND_RESPONSE_JSON_SCHEMA,
  ChunkKind,
  VerificationLanguage,
  chunkEdgePromptOf,
  chunkKindPromptOf,
  completionChunkEdgeExtractorOf,
  completionChunkKindJudgeOf,
  retryOnEmptyChoicesOf,
} from '@akasha/core';
import { loadBudget, recordSpend, requireBalance } from './budget';
import { chunkKindSummaryOf, judgeAgreementOf } from './chunk-kind-summary';
import { JSON_INDENT, MODEL_SAFETY_MARGIN_USD, MODEL_SPEND_CAP_USD } from './constants';
import { environmentOf } from './adapters/env';
import { nodeFileSystemOf } from './adapters/node-file-system-adapter';
import { durationRecordingFetcherOf, nodeFetcher } from './adapters/node-adapters';
import { edgeCompletionOf, MODEL_SPEND_FILE_NAME } from './adapters/model-gateway-adapter';
import {
  CHUNK_KIND_ANSWER_KEY_PATH,
  CHUNK_KIND_CORPUS_PATH,
  CHUNK_KIND_EXTRACTOR_PREDICTIONS_PATH,
  CHUNK_KIND_PREDICTIONS_PATH,
  resultPathOf,
} from './paths';
import type { Budget } from './types/budget.types';
import type { ChunkKindCorpusRow, ChunkPrediction } from './types/chunk-kind-summary.types';
import type { ExtractorPrediction } from './types/run-chunk-kind-benchmark.types';

const fileSystem = nodeFileSystemOf();
const MODEL_SPEND_PATH = resultPathOf({ fileName: MODEL_SPEND_FILE_NAME });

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

function loadCorpus(): ChunkKindCorpusRow[] {
  const corpus = corpusSchema.parse(JSON.parse(fileSystem.readText({ path: CHUNK_KIND_CORPUS_PATH })));
  const kindById = new Map(
    answerKeySchema.parse(JSON.parse(fileSystem.readText({ path: CHUNK_KIND_ANSWER_KEY_PATH }))).map((entry) => [entry.id, entry.kind]),
  );
  return corpus.map((row) => {
    const kind = kindById.get(row.id);
    if (kind === undefined) throw new Error(`No answer key for chunk ${row.id}`);
    return { ...row, kind };
  });
}

function loadPredictions(): ChunkPrediction[] {
  if (!fileSystem.exists({ path: CHUNK_KIND_PREDICTIONS_PATH })) throw new Error('No predictions file: run the judge mode first');
  return predictionsSchema.parse(JSON.parse(fileSystem.readText({ path: CHUNK_KIND_PREDICTIONS_PATH })));
}

function sumOf({ values }: { values: number[] }): number {
  return values.reduce((total, value) => total + value, NO_COST);
}

function budgetOf(): Budget {
  return loadBudget({ path: MODEL_SPEND_PATH, capUsd: MODEL_SPEND_CAP_USD, marginUsd: MODEL_SAFETY_MARGIN_USD, fileSystem });
}

async function judgeCorpus({ corpus, budget }: { corpus: ChunkKindCorpusRow[]; budget: Budget }): Promise<ChunkPrediction[]> {
  const durations: number[] = [];
  const fetcher = durationRecordingFetcherOf({ fetcher: nodeFetcher(), durations });
  const judge = completionChunkKindJudgeOf({ completion: edgeCompletionOf({ environment: environmentOf(), fetcher }) });
  return corpus.reduce<Promise<ChunkPrediction[]>>(async (previous, row) => {
    const predictions = await previous;
    requireBalance({ budget, estimateUsd: CHUNK_JUDGE_ESTIMATE_USD });
    const durationsBefore = durations.length;
    const outcome = await retryOnEmptyChoicesOf({
      attempt: () =>
        judge.judge({
          text: row.text,
          instructions: chunkKindPromptOf(),
          responseSchema: CHUNK_KIND_RESPONSE_JSON_SCHEMA,
        }),
    });
    const latencyMs = sumOf({ values: durations.slice(durationsBefore) });
    if ('reason' in outcome) {
      return [...predictions, { id: row.id, kind: null, costUsd: NO_COST, latencyMs, failureReason: outcome.reason }];
    }
    recordSpend({ budget, costUsd: outcome.costUsd });
    return [...predictions, { id: row.id, kind: outcome.kind, costUsd: outcome.costUsd, latencyMs, failureReason: null }];
  }, Promise.resolve([]));
}

async function extractCorpus({ corpus, budget }: { corpus: ChunkKindCorpusRow[]; budget: Budget }): Promise<ExtractorPrediction[]> {
  const durations: number[] = [];
  const fetcher = durationRecordingFetcherOf({ fetcher: nodeFetcher(), durations });
  const extractor = completionChunkEdgeExtractorOf({ completion: edgeCompletionOf({ environment: environmentOf(), fetcher }) });
  return corpus.reduce<Promise<ExtractorPrediction[]>>(async (previous, row) => {
    const predictions = await previous;
    requireBalance({ budget, estimateUsd: CHUNK_EXTRACT_ESTIMATE_USD });
    const durationsBefore = durations.length;
    const outcome = await retryOnEmptyChoicesOf({
      attempt: () =>
        extractor.extract({
          text: row.text,
          language: EXTRACT_LANGUAGE,
          instructions: chunkEdgePromptOf(),
          responseSchema: CHUNK_EDGE_RESPONSE_JSON_SCHEMA,
        }),
    });
    const latencyMs = sumOf({ values: durations.slice(durationsBefore) });
    if ('reason' in outcome) {
      return [...predictions, { id: row.id, kind: null, costUsd: NO_COST, latencyMs, failureReason: outcome.reason, edgeCount: NO_EDGES }];
    }
    recordSpend({ budget, costUsd: outcome.costUsd });
    return [
      ...predictions,
      { id: row.id, kind: outcome.kind, costUsd: outcome.costUsd, latencyMs, failureReason: null, edgeCount: outcome.edges.length },
    ];
  }, Promise.resolve([]));
}

async function main(): Promise<void> {
  const mode = z.enum(RunMode).parse(process.argv[2]);
  const corpus = loadCorpus();
  if (mode === RunMode.Judge) {
    const predictions = await judgeCorpus({ corpus, budget: budgetOf() });
    fileSystem.writeText({ path: CHUNK_KIND_PREDICTIONS_PATH, text: `${JSON.stringify(predictions, null, JSON_INDENT)}\n` });
  }
  if (mode === RunMode.Extract) {
    const judgePredictions = loadPredictions();
    const extractorPredictions = await extractCorpus({ corpus, budget: budgetOf() });
    fileSystem.writeText({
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
  const summary = chunkKindSummaryOf({ corpus, predictions: loadPredictions() });
  process.stdout.write(`${JSON.stringify(summary, null, JSON_INDENT)}\n`);
}

await main();
