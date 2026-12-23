import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { ChunkKind } from '@akasha/core';
import { openRouterChunkKindJudgeOf } from '@akasha/edge-extractor-openrouter';
import { type Budget, loadBudget, recordSpend, requireBalance } from './budget';
import { type ChunkKindCorpusRow, type ChunkPrediction, chunkKindSummaryOf } from './chunk-kind-summary';
import { JSON_INDENT, OPENROUTER_BASE_URL, OPENROUTER_SAFETY_MARGIN_USD, OPENROUTER_SPEND_CAP_USD } from './constants';
import { durationRecordingFetcherOf, loadOpenRouterKey } from './openrouter';
import { nodeFetcher } from './node-adapters';
import { CHUNK_KIND_ANSWER_KEY_PATH, CHUNK_KIND_CORPUS_PATH, CHUNK_KIND_PREDICTIONS_PATH, OPENROUTER_SPEND_PATH } from './paths';

enum RunMode {
  Judge = 'judge',
  Report = 'report',
}

const CHUNK_JUDGE_ESTIMATE_USD = 0.0001;
const NO_COST = 0;

const corpusSchema = z.array(
  z.object({ id: z.string(), sourceId: z.string(), windowIndex: z.number().int().nonnegative(), text: z.string() }),
);
const answerKeySchema = z.array(z.object({ id: z.string(), kind: z.enum(ChunkKind) }));
const predictionsSchema = z.array(
  z.object({
    id: z.string(),
    kind: z.enum(ChunkKind).nullable(),
    costUsd: z.number().nonnegative(),
    latencyMs: z.number().nonnegative(),
    failureReason: z.string().nullable(),
  }),
);

function loadCorpus(): ChunkKindCorpusRow[] {
  const corpus = corpusSchema.parse(JSON.parse(readFileSync(CHUNK_KIND_CORPUS_PATH, 'utf8')));
  const kindById = new Map(
    answerKeySchema.parse(JSON.parse(readFileSync(CHUNK_KIND_ANSWER_KEY_PATH, 'utf8'))).map((entry) => [entry.id, entry.kind]),
  );
  return corpus.map((row) => {
    const kind = kindById.get(row.id);
    if (kind === undefined) throw new Error(`No answer key for chunk ${row.id}`);
    return { ...row, kind };
  });
}

function loadPredictions(): ChunkPrediction[] {
  if (!existsSync(CHUNK_KIND_PREDICTIONS_PATH)) throw new Error('No predictions file: run the judge mode first');
  return predictionsSchema.parse(JSON.parse(readFileSync(CHUNK_KIND_PREDICTIONS_PATH, 'utf8')));
}

function sumOf({ values }: { values: number[] }): number {
  return values.reduce((total, value) => total + value, NO_COST);
}

async function judgeCorpus({ corpus, budget }: { corpus: ChunkKindCorpusRow[]; budget: Budget }): Promise<ChunkPrediction[]> {
  const durations: number[] = [];
  const judge = openRouterChunkKindJudgeOf({
    apiKey: loadOpenRouterKey(),
    baseUrl: OPENROUTER_BASE_URL,
    fetcher: durationRecordingFetcherOf({ fetcher: nodeFetcher(), durations }),
  });
  return corpus.reduce<Promise<ChunkPrediction[]>>(async (previous, row) => {
    const predictions = await previous;
    requireBalance({ budget, estimateUsd: CHUNK_JUDGE_ESTIMATE_USD });
    const durationsBefore = durations.length;
    const outcome = await judge.judge({ text: row.text });
    const latencyMs = sumOf({ values: durations.slice(durationsBefore) });
    if ('reason' in outcome) {
      return [...predictions, { id: row.id, kind: null, costUsd: NO_COST, latencyMs, failureReason: outcome.reason }];
    }
    recordSpend({ budget, costUsd: outcome.costUsd });
    return [...predictions, { id: row.id, kind: outcome.kind, costUsd: outcome.costUsd, latencyMs, failureReason: null }];
  }, Promise.resolve([]));
}

async function main(): Promise<void> {
  const mode = z.enum(RunMode).parse(process.argv[2]);
  const corpus = loadCorpus();
  if (mode === RunMode.Judge) {
    const budget = loadBudget({ path: OPENROUTER_SPEND_PATH, capUsd: OPENROUTER_SPEND_CAP_USD, marginUsd: OPENROUTER_SAFETY_MARGIN_USD });
    const predictions = await judgeCorpus({ corpus, budget });
    writeFileSync(CHUNK_KIND_PREDICTIONS_PATH, `${JSON.stringify(predictions, null, JSON_INDENT)}\n`);
  }
  const summary = chunkKindSummaryOf({ corpus, predictions: loadPredictions() });
  process.stdout.write(`${JSON.stringify(summary, null, JSON_INDENT)}\n`);
}

await main();
