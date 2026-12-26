import { tmpdir } from 'node:os';
import {
  AgentRole,
  ConnectionBoxMode,
  Domain,
  EdgeEligibility,
  EdgeRejectionReason,
  IMPORT_BATCH_MAX_ITEMS,
  ImportOutcome,
  judgedKindCountsOf,
  type ChunkKind,
  type KindVisibility,
  MediaType,
  Sensitivity,
  Tool,
  type EdgeIneligibility,
} from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser } from './browser';
import type { SignedInBrowser } from './types/browser.types';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect } from './oauth';
import type { Connection } from './types/oauth.types';
import { AiMode, migrateDatabase, startServer } from './server';
import type { RunningServerHandle } from './types/server.types';

const fileSystem = nodeFileSystemOf();

const SEEDED_SOURCE_COUNT = 250;
const SEED_PARAGRAPH_REPEATS = 120;
const SEED_SENTENCE = 'Conversei com a Ana sobre o projeto da casa nova e ela vai revisar o orcamento na sexta-feira com o Pedro. ';
const SEED_ORIGINAL_DATE = '2026-03-04';
const SEED_MODEL = 'e2e';
const BACKLOG_LIMIT = 5;
const SEED_TIMEOUT_MILLISECONDS = 120 * 1000;
const HOUSE = { slug: 'house', name: 'House', domain: Domain.Work, sensitivity: Sensitivity.Personal };

const NO_INELIGIBLE: Record<EdgeIneligibility, number> = {
  [EdgeEligibility.EmptyText]: 0,
  [EdgeEligibility.AboveCeiling]: 0,
};
const NO_REJECTED: Record<EdgeRejectionReason, number> = {
  [EdgeRejectionReason.From]: 0,
  [EdgeRejectionReason.Relation]: 0,
  [EdgeRejectionReason.Label]: 0,
  [EdgeRejectionReason.To]: 0,
  [EdgeRejectionReason.Evidence]: 0,
  [EdgeRejectionReason.ValidFrom]: 0,
  [EdgeRejectionReason.Confidence]: 0,
  [EdgeRejectionReason.Unreadable]: 0,
  [EdgeRejectionReason.Ungrounded]: 0,
  [EdgeRejectionReason.Placeholder]: 0,
  [EdgeRejectionReason.SelfLink]: 0,
};
const NO_JUDGED_KINDS = judgedKindCountsOf({ tallies: [], ignoredKinds: [] });

type BacklogOutcome = {
  enqueued: number;
  alreadyQueued: number;
  ineligible: number;
  ineligibleByReason: Record<EdgeIneligibility, number>;
  rejectedByReason: Record<EdgeRejectionReason, number>;
  remaining: number;
  byJudgedKind: Record<ChunkKind, Record<KindVisibility, number>>;
};

let directory: string;
let server: RunningServerHandle;
let browser: SignedInBrowser;
let owner: Connection;

function seedItemOf({ index }: { index: number }): Record<string, string | string[]> {
  return {
    externalReference: `edge-backlog-${index}`,
    originalDate: SEED_ORIGINAL_DATE,
    box: HOUSE.slug,
    sourceType: MediaType.Note,
    title: `Nota ${index}`,
    text: `${String(index)} ${SEED_SENTENCE.repeat(SEED_PARAGRAPH_REPEATS)}`,
    model: SEED_MODEL,
    media: [],
  };
}

async function seedSources(): Promise<void> {
  const batchStarts = Array.from(
    { length: Math.ceil(SEEDED_SOURCE_COUNT / IMPORT_BATCH_MAX_ITEMS) },
    (_, batch) => batch * IMPORT_BATCH_MAX_ITEMS,
  );
  await batchStarts.reduce<Promise<void>>(async (previous, start) => {
    await previous;
    const items = Array.from({ length: Math.min(IMPORT_BATCH_MAX_ITEMS, SEEDED_SOURCE_COUNT - start) }, (_, offset) =>
      seedItemOf({ index: start + offset }),
    );
    const outcome = await contentOfCall<{ results: { outcome: string }[] }>({
      token: owner.accessToken,
      name: Tool.ImportSources,
      args: { items },
    });
    if (outcome.results.some((result) => result.outcome !== ImportOutcome.Created)) throw new Error('a seeded source was not created');
  }, Promise.resolve());
}

beforeAll(async () => {
  directory = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: DIRECTORY_PREFIX });
  migrateDatabase({ directory });
  server = await startServer({ directory, variables: {}, ai: AiMode.Local });
  browser = await openBrowser();
  await enrollPasskey({ page: browser.page, inviteAddress: await createInvite({ directory, label: 'e2e backlog owner' }) });
  owner = await connect({ page: browser.page, role: AgentRole.Owner });
  await contentOfCall({ token: owner.accessToken, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.All } });
  await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: HOUSE });
}, 300_000);

afterAll(async () => {
  await browser?.browser.close();
  await server?.stop();
  await fileSystem.removeTree({ path: directory });
});

describe('edge extraction backlog on a large brain', () => {
  it(
    'scans every seeded source and still answers with the exact counts',
    async () => {
      await seedSources();
      const backlog = await contentOfCall<BacklogOutcome>({
        token: owner.accessToken,
        name: Tool.EdgeExtractionBacklog,
        args: { limit: BACKLOG_LIMIT },
      });
      expect(backlog).toEqual({
        enqueued: 0,
        alreadyQueued: SEEDED_SOURCE_COUNT,
        ineligible: 0,
        ineligibleByReason: NO_INELIGIBLE,
        rejectedByReason: NO_REJECTED,
        remaining: 0,
        byJudgedKind: NO_JUDGED_KINDS,
      });
    },
    SEED_TIMEOUT_MILLISECONDS,
  );
});
