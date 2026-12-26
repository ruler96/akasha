import { tmpdir } from 'node:os';
import {
  AgentRole,
  Domain,
  EdgeEligibility,
  EdgeJobState,
  EdgeRejectionReason,
  judgedKindCountsOf,
  MediaType,
  Sensitivity,
  Tool,
  type ChunkKind,
  type EdgeIneligibility,
  type KindVisibility,
} from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser } from './browser';
import type { SignedInBrowser } from './types/browser.types';
import { DIRECTORY_PREFIX, SERVER_ORIGIN } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect } from './oauth';
import type { Connection } from './types/oauth.types';
import { AiMode, migrateDatabase, startServer } from './server';
import type { RunningServerHandle } from './types/server.types';

const fileSystem = nodeFileSystemOf();

const INTIMATE_BOX = { slug: 'intimo', name: 'Intimo', domain: Domain.Relationships, sensitivity: Sensitivity.Intimate };
const INTIMATE_TEXT_FIRST = 'Conversei com a Ana sobre o projeto da casa nova e ela vai revisar o orcamento na sexta-feira.';
const INTIMATE_TEXT_SECOND = 'Ana contou que a mudanca para a casa nova acontece em marco e que ela quer dividir as despesas com o irmao.';
const BACKLOG_LIMIT = 50;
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

type BacklogCounts = {
  enqueued: number;
  alreadyQueued: number;
  ineligible: number;
  ineligibleByReason: Record<EdgeIneligibility, number>;
  remaining: number;
  byJudgedKind: Record<ChunkKind, Record<KindVisibility, number>>;
};
type ExtractionStatus = { edgeExtraction: { ceiling: Sensitivity; countByState: Record<EdgeJobState, number> } };

let directory: string;
let server: RunningServerHandle;
let browser: SignedInBrowser;
let owner: Connection;

function rememberIntimate({ text, title }: { text: string; title: string }): Promise<unknown> {
  return contentOfCall({
    token: owner.accessToken,
    name: Tool.Remember,
    args: {
      text,
      sourceType: MediaType.Note,
      title,
      model: 'e2e',
      box: INTIMATE_BOX.slug,
      domain: INTIMATE_BOX.domain,
      sensitivity: INTIMATE_BOX.sensitivity,
    },
  });
}

function queueEdgeBacklog(): Promise<BacklogCounts> {
  return contentOfCall<BacklogCounts>({ token: owner.accessToken, name: Tool.EdgeExtractionBacklog, args: { limit: BACKLOG_LIMIT } });
}

beforeAll(async () => {
  directory = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: DIRECTORY_PREFIX });
  migrateDatabase({ directory });
  server = await startServer({ directory, ai: AiMode.Local });
  browser = await openBrowser();
  const mcpAddress = await enrollPasskey({
    page: browser.page,
    inviteAddress: await createInvite({ directory, label: 'e2e edge ceiling' }),
  });
  expect(mcpAddress).toBe(`${SERVER_ORIGIN}/mcp`);
  owner = await connect({ page: browser.page, role: AgentRole.Owner });
});

afterAll(async () => {
  await browser.browser.close();
  await server.stop();
  await fileSystem.removeTree({ path: directory });
});

describe('owner edge extraction ceiling', () => {
  it('queues the intimate sources only after the owner raises the ceiling to secret', async () => {
    await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: INTIMATE_BOX });
    await rememberIntimate({ text: INTIMATE_TEXT_FIRST, title: 'Casa nova' });
    await rememberIntimate({ text: INTIMATE_TEXT_SECOND, title: 'Despesas da casa' });

    const statusAtPersonal = await contentOfCall<ExtractionStatus>({ token: owner.accessToken, name: Tool.ExtractionStatus, args: {} });
    expect(statusAtPersonal.edgeExtraction.ceiling).toBe(Sensitivity.Personal);
    expect(await queueEdgeBacklog()).toEqual({
      enqueued: 0,
      alreadyQueued: 0,
      ineligible: 2,
      ineligibleByReason: { ...NO_INELIGIBLE, [EdgeEligibility.AboveCeiling]: 2 },
      rejectedByReason: NO_REJECTED,
      remaining: 0,
      byJudgedKind: NO_JUDGED_KINDS,
    });

    const confirmed = await contentOfCall({
      token: owner.accessToken,
      name: Tool.SetEdgeExtractionCeiling,
      args: { ceiling: Sensitivity.Secret },
    });
    expect(confirmed).toEqual({ ceiling: Sensitivity.Secret });

    expect(await queueEdgeBacklog()).toEqual({
      enqueued: 2,
      alreadyQueued: 0,
      ineligible: 0,
      ineligibleByReason: NO_INELIGIBLE,
      rejectedByReason: NO_REJECTED,
      remaining: 0,
      byJudgedKind: NO_JUDGED_KINDS,
    });
    const statusAtSecret = await contentOfCall<ExtractionStatus>({ token: owner.accessToken, name: Tool.ExtractionStatus, args: {} });
    expect(statusAtSecret.edgeExtraction.ceiling).toBe(Sensitivity.Secret);
    expect(statusAtSecret.edgeExtraction.countByState[EdgeJobState.Pending]).toBe(2);
  });
});
