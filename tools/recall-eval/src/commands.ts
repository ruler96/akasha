import { ListenerLifetime, PortBinding, type Environment, type FileSystem, type LoopbackListener } from '@akasha/core';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { withRateLimitRetry, type Fetcher, type RetryAdapters } from '@akasha/client';
import { z } from 'zod';
import { classifyFailures, scoreSchema, summarizeClassification } from './classify';
import { ANSWERED_ARM, Command, PASSING_SCORE, SHOWN_RANK_CUTOFF } from './constants';
import { openGateway } from './environment';
import { buildGold, readSourceTexts } from './gold';
import { jsonLinesOf, prettyJsonOf, readJsonLines, writePrivateFile } from './json-files';
import { goldSchema, questionSchema, type Question } from './questions';
import { markdownOf } from './report';
import { runSearchEval } from './search-eval';
import { createSearchRunner } from './search-runner';
import { BUILT_IN_STRATEGIES } from './strategies';
import { traceEntrySchema } from './trace-log';
import { createTraceProxy } from './trace-proxy';

export const USAGE = [
  'usage: recall-eval gold --questions <file>... --records <records.jsonl> --out <gold.jsonl>',
  '       recall-eval search --questions <file>... --gold <gold.jsonl> --out <directory> [--session <file>]',
  '       recall-eval trace-proxy --port <number> --log <file> --session <file>',
  '       recall-eval classify --trace <file> --gold <gold.jsonl> --scores <file>... --records <records.jsonl> --out <file> [--arm <name>] [--cutoff <rank>] [--include-queries]',
].join('\n');

const EVAL_JSON_FILE = 'eval.json';
const EVAL_MARKDOWN_FILE = 'eval.md';

type Network = { environment: Environment; fetcher: Fetcher; retryAdapters: RetryAdapters };

function required({ value }: { value: string | undefined }): string {
  if (value === undefined) throw new Error(USAGE);
  return value;
}

export function errorMessageOf({ error }: { error: unknown }): string {
  return error instanceof Error ? error.message : String(error);
}

function questionsOf({ fileSystem, paths }: { fileSystem: FileSystem; paths: string[] }): Promise<Question[]> {
  return Promise.all(paths.map((path) => readJsonLines({ fileSystem, path, schema: questionSchema }))).then((sets) => sets.flat());
}

async function goldCommand({ argv, fileSystem }: { argv: string[]; fileSystem: FileSystem }): Promise<string> {
  const { values } = parseArgs({
    args: argv,
    options: { questions: { type: 'string', multiple: true }, records: { type: 'string' }, out: { type: 'string' } },
    strict: true,
  });
  const questions = await questionsOf({ fileSystem, paths: values.questions === undefined ? [] : values.questions });
  const { referenceToIds } = await readSourceTexts({ fileSystem, recordsPath: resolve(required({ value: values.records })) });
  const gold = buildGold({ questions, referenceToIds });
  await writePrivateFile({ fileSystem, path: resolve(required({ value: values.out })), content: jsonLinesOf({ items: gold }) });
  const unmapped = gold.reduce((total, entry) => total + entry.unmapped.length, 0);
  const mapped = gold.reduce((total, entry) => total + entry.goldSourceIds.length, 0);
  return `questions ${gold.length}, gold sources mapped ${mapped}, unmapped ${unmapped}, questions without gold ${gold.filter((entry) => entry.goldSourceIds.length === 0).length}`;
}

async function searchCommand({ argv, fileSystem, network }: { argv: string[]; fileSystem: FileSystem; network: Network }): Promise<string> {
  const { values } = parseArgs({
    args: argv,
    options: {
      questions: { type: 'string', multiple: true },
      gold: { type: 'string' },
      out: { type: 'string' },
      session: { type: 'string' },
    },
    strict: true,
  });
  const questions = await questionsOf({ fileSystem, paths: values.questions === undefined ? [] : values.questions });
  const gold = await readJsonLines({ fileSystem, path: resolve(required({ value: values.gold })), schema: goldSchema });
  const gateway = openGateway({
    environment: network.environment,
    fileSystem,
    sessionPath: values.session === undefined ? null : resolve(values.session),
    fetcher: withRateLimitRetry({ ...network.retryAdapters, fetcher: network.fetcher }),
    clock: network.retryAdapters.clock,
  });
  const report = await runSearchEval({ questions, gold, runner: createSearchRunner({ gateway }), strategies: BUILT_IN_STRATEGIES });
  const directory = resolve(required({ value: values.out }));
  await writePrivateFile({ fileSystem, path: resolve(directory, EVAL_JSON_FILE), content: prettyJsonOf({ value: report }) });
  await writePrivateFile({ fileSystem, path: resolve(directory, EVAL_MARKDOWN_FILE), content: markdownOf({ report }) });
  return `evaluated ${report.evaluated} questions, wrote ${EVAL_JSON_FILE} and ${EVAL_MARKDOWN_FILE} to ${directory}`;
}

async function traceProxyCommand({
  argv,
  fileSystem,
  loopbackListener,
  network,
}: {
  argv: string[];
  fileSystem: FileSystem;
  loopbackListener: LoopbackListener;
  network: Network;
}): Promise<string> {
  const { values } = parseArgs({
    args: argv,
    options: { port: { type: 'string' }, log: { type: 'string' }, session: { type: 'string' } },
    strict: true,
  });
  const gateway = openGateway({
    environment: network.environment,
    fileSystem,
    sessionPath: resolve(required({ value: values.session })),
    fetcher: withRateLimitRetry({ ...network.retryAdapters, fetcher: network.fetcher }),
    clock: network.retryAdapters.clock,
  });
  const handler = createTraceProxy({
    fileSystem,
    gateway,
    logPath: resolve(required({ value: values.log })),
    clock: network.retryAdapters.clock,
  });
  const port = z.coerce
    .number()
    .int()
    .min(0)
    .parse(required({ value: values.port }));
  const listener = await loopbackListener({
    lifetime: { kind: ListenerLifetime.UntilClosed },
    binding: { kind: PortBinding.Fixed, port },
    onRequest: handler,
  });
  return `trace proxy listening on 127.0.0.1:${listener.port}`;
}

async function classifyCommand({ argv, fileSystem }: { argv: string[]; fileSystem: FileSystem }): Promise<string> {
  const { values } = parseArgs({
    args: argv,
    options: {
      trace: { type: 'string' },
      gold: { type: 'string' },
      scores: { type: 'string', multiple: true },
      records: { type: 'string' },
      out: { type: 'string' },
      arm: { type: 'string' },
      cutoff: { type: 'string' },
      'include-queries': { type: 'boolean' },
    },
    strict: true,
  });
  const scoreSets = await Promise.all(
    (values.scores === undefined ? [] : values.scores).map((path) =>
      readJsonLines({ fileSystem, path: resolve(path), schema: scoreSchema }),
    ),
  );
  const { idToText } = await readSourceTexts({ fileSystem, recordsPath: resolve(required({ value: values.records })) });
  const classified = classifyFailures({
    scores: scoreSets.flat(),
    gold: await readJsonLines({ fileSystem, path: resolve(required({ value: values.gold })), schema: goldSchema }),
    trace: await readJsonLines({ fileSystem, path: resolve(required({ value: values.trace })), schema: traceEntrySchema }),
    goldTexts: idToText,
    arm: values.arm === undefined ? ANSWERED_ARM : values.arm,
    passingScore: PASSING_SCORE,
    shownRankCutoff: values.cutoff === undefined ? SHOWN_RANK_CUTOFF : Number(values.cutoff),
    includeQueries: values['include-queries'] === true,
  });
  await writePrivateFile({ fileSystem, path: resolve(required({ value: values.out })), content: jsonLinesOf({ items: classified }) });
  return prettyJsonOf({ value: summarizeClassification({ classified }) });
}

export async function runCommand({
  argv,
  fileSystem,
  loopbackListener,
  network,
}: {
  argv: string[];
  fileSystem: FileSystem;
  loopbackListener: LoopbackListener;
  network: Network;
}): Promise<string> {
  const [command, ...rest] = argv;
  if (command === Command.Gold) return goldCommand({ argv: rest, fileSystem });
  if (command === Command.Search) return searchCommand({ argv: rest, fileSystem, network });
  if (command === Command.TraceProxy) return traceProxyCommand({ argv: rest, fileSystem, loopbackListener, network });
  if (command === Command.Classify) return classifyCommand({ argv: rest, fileSystem });
  throw new Error(USAGE);
}
