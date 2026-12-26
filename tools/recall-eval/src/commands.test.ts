import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Tool } from '@akasha/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { nodeLoopbackListener } from '@akasha/loopback-listener-adapters';
import { runCommand, USAGE } from './commands';
import { fakeAnswerReader } from '../test/fakes/fake-answer-reader';
import { recallOauthPortsOf } from './recall-wiring';

import { jsonLinesOf } from './json-files';
import { QUESTIONS } from './fixtures';

const { oauthClient } = recallOauthPortsOf();

const PERMISSION_MASK = 0o777;
const PRIVATE_FILE_MODE = 0o600;

let workspace: string;

beforeEach(async () => {
  workspace = await mkdtemp(join(tmpdir(), 'recall-eval-'));
});

afterEach(async () => {
  await rm(workspace, { recursive: true, force: true });
});

function sourceRecord({ id, externalReference, text }: { id: string; externalReference: string; text: string }): string {
  return JSON.stringify({
    record: 'source',
    id,
    mediaType: 'note',
    contentHash: 'a'.repeat(64),
    ingestedAt: '2026-12-01T10:00:00.000Z',
    domain: 'work',
    sensitivity: 'personal',
    boxId: 1,
    injectionSuspected: 0,
    title: 'Title',
    occurredAt: null,
    url: null,
    originalDate: null,
    externalReference,
    supersededBy: null,
    partOfSourceId: null,
    partIndex: null,
    text,
  });
}

async function prepare(): Promise<{ questionsPath: string; recordsPath: string; goldPath: string }> {
  const questionsPath = join(workspace, 'questions.jsonl');
  const recordsPath = join(workspace, 'records.jsonl');
  await writeFile(questionsPath, jsonLinesOf({ items: QUESTIONS }));
  await writeFile(
    recordsPath,
    [
      sourceRecord({ id: 'source-mortgage', externalReference: 'notes:house/mortgage.md', text: 'Marta signed the mortgage' }),
      sourceRecord({ id: 'source-trip', externalReference: 'notes:travel/trip.md', text: 'Paulo booked the hotel' }),
    ].join('\n'),
  );
  return { questionsPath, recordsPath, goldPath: join(workspace, 'gold.jsonl') };
}

const fileSystem = nodeFileSystemOf();
const loopbackListener = nodeLoopbackListener();
const network = {
  environment: { valueOf: () => null },
  fetcher: () => Promise.reject(new Error('no network in this test')),
  clock: () => 0,
  readAnswer: fakeAnswerReader,
  oauthClient,
};

describe('recall-eval commands', () => {
  it('writes the gold file privately and reports the mapped and unmapped counts', async () => {
    const { questionsPath, recordsPath, goldPath } = await prepare();
    const summary = await runCommand({
      fileSystem,
      loopbackListener,
      network,
      argv: ['gold', '--questions', questionsPath, '--records', recordsPath, '--out', goldPath],
    });
    expect(summary).toBe('questions 3, gold sources mapped 2, unmapped 0, questions without gold 1');
    const lines = (await readFile(goldPath, 'utf8'))
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line));
    expect(lines[0]).toEqual({ id: 'Q1', goldSourceIds: ['source-mortgage'], unmapped: [] });
    expect((await stat(goldPath)).mode & PERMISSION_MASK).toBe(PRIVATE_FILE_MODE);
  });

  it('classifies the failures of a trace and prints the summary', async () => {
    const { questionsPath, recordsPath, goldPath } = await prepare();
    await runCommand({
      fileSystem,
      loopbackListener,
      network,
      argv: ['gold', '--questions', questionsPath, '--records', recordsPath, '--out', goldPath],
    });
    const tracePath = join(workspace, 'trace.jsonl');
    const scoresPath = join(workspace, 'scores.jsonl');
    const outPath = join(workspace, 'classified.jsonl');
    await writeFile(
      tracePath,
      jsonLinesOf({
        items: [
          {
            at: '2026-12-17T10:00:00.000Z',
            agent: null,
            question: 'Q1',
            tool: Tool.Search,
            args: { terms: ['mortgage'] },
            sourceIds: [],
            bytes: 1,
            milliseconds: 1,
            status: 200,
          },
        ],
      }),
    );
    await writeFile(scoresPath, jsonLinesOf({ items: [{ id: 'Q1', arm: 'akasha', score: 0, category: 'fact_lookup' }] }));
    const summary = await runCommand({
      fileSystem,
      loopbackListener,
      network,
      argv: ['classify', '--trace', tracePath, '--gold', goldPath, '--scores', scoresPath, '--records', recordsPath, '--out', outPath],
    });
    expect(JSON.parse(summary ?? '')).toMatchObject({ failed: 1, byCause: { INDEX: 1 } });
    expect(JSON.parse((await readFile(outPath, 'utf8')).trim())).toMatchObject({ id: 'Q1', cause: 'INDEX', queriesTried: 1 });
  });

  it('refuses an unknown command and a missing option with the usage', async () => {
    await expect(runCommand({ fileSystem, loopbackListener, network, argv: ['nope'] })).rejects.toThrow(USAGE);
    await expect(runCommand({ fileSystem, loopbackListener, network, argv: ['gold'] })).rejects.toThrow(USAGE);
  });
});
