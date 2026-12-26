import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import {
  AgentRole,
  ConnectionBoxMode,
  CURRENT_EXPORT_FORMAT,
  Domain,
  MediaType,
  Sensitivity,
  Tool,
  restoreBatchesOf,
  restoreRecordSchema,
} from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { enrollPasskey, openBrowser } from './browser';
import type { SignedInBrowser } from './types/browser.types';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect } from './oauth';
import { AiMode, migrateDatabase, startServer } from './server';
import type { RunningServerHandle } from './types/server.types';

const fileSystem = nodeFileSystemOf();

const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const MEMO_TEXT = 'Restore memo\nPending: send the restored vector check to Marta';
const EXPORT_PAGE_LIMIT = 100;
const VECTOR_TIMEOUT_MILLISECONDS = 60_000;
const VECTOR_POLL_INTERVAL_MILLISECONDS = 500;
const SETUP_TIMEOUT_MILLISECONDS = 300_000;
const CLOUDFLARE_CREDENTIALS_PRESENT = process.env.CLOUDFLARE_ACCOUNT_ID !== undefined && process.env.CLOUDFLARE_API_TOKEN !== undefined;

type ExportPage = { records: unknown[]; nextCursor: string | null };
type StatusOutcome = { vectorBackfill: { pendingSources: number } };

let directory: string;
let server: RunningServerHandle;
let sourceBrowser: SignedInBrowser;
let restoredBrowser: SignedInBrowser;

async function exportedRecordsOf({ token }: { token: string }): Promise<unknown[]> {
  const collect = async ({ cursor, records }: { cursor: string | undefined; records: unknown[] }): Promise<unknown[]> => {
    const page = await contentOfCall<ExportPage>({ token, name: Tool.ExportRecords, args: { cursor, limit: EXPORT_PAGE_LIMIT } });
    const gathered = [...records, ...page.records];
    if (page.nextCursor === null) return gathered;
    return collect({ cursor: page.nextCursor, records: gathered });
  };
  return collect({ cursor: undefined, records: [] });
}

async function restoreInto({ token, exported }: { token: string; exported: unknown[] }): Promise<void> {
  const batches = await restoreBatchesOf({
    records: exported.map((record) => restoreRecordSchema.parse(record)),
    digest: {
      digestOf: async ({ text }) => createHash('sha256').update(text).digest('hex'),
      digestOfBytes: async ({ bytes }) => createHash('sha256').update(bytes).digest('hex'),
    },
  });
  const lastIndex = batches.length - 1;
  await batches.reduce<Promise<void>>(async (previous, batch, index) => {
    await previous;
    await contentOfCall({
      token,
      name: Tool.RestoreRecords,
      args: { records: batch, format: CURRENT_EXPORT_FORMAT, isLastBatch: index === lastIndex },
    });
  }, Promise.resolve());
}

beforeAll(async () => {
  directory = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: DIRECTORY_PREFIX });
  migrateDatabase({ directory });
  server = await startServer({ directory, ai: AiMode.Remote });
  sourceBrowser = await openBrowser();
  restoredBrowser = await openBrowser();
  await enrollPasskey({ page: sourceBrowser.page, inviteAddress: await createInvite({ directory, label: 'e2e restore vectors source' }) });
}, SETUP_TIMEOUT_MILLISECONDS);

afterAll(async () => {
  await sourceBrowser?.browser.close();
  await restoredBrowser?.browser.close();
  await server?.stop();
  await fileSystem.removeTree({ path: directory });
});

describe.skipIf(!CLOUDFLARE_CREDENTIALS_PRESENT)('restore on the real worker embeds the restored sources', () => {
  it(
    'a restored brain reaches zero pending vectors without another write',
    async () => {
      const source = await connect({ page: sourceBrowser.page, role: AgentRole.Owner });
      await contentOfCall({ token: source.accessToken, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.All } });
      await contentOfCall({ token: source.accessToken, name: Tool.CreateBox, args: CAREER });
      await contentOfCall({
        token: source.accessToken,
        name: Tool.Remember,
        args: {
          sourceType: MediaType.Note,
          title: 'Restore memo',
          model: 'e2e',
          text: MEMO_TEXT,
          box: CAREER.slug,
          domain: CAREER.domain,
          sensitivity: CAREER.sensitivity,
        },
      });
      const exported = await exportedRecordsOf({ token: source.accessToken });

      await enrollPasskey({
        page: restoredBrowser.page,
        inviteAddress: await createInvite({ directory, label: 'e2e restore vectors restored' }),
      });
      const restored = await connect({ page: restoredBrowser.page, role: AgentRole.Owner });
      await contentOfCall({ token: restored.accessToken, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.All } });
      await restoreInto({ token: restored.accessToken, exported });

      await vi.waitFor(
        async () => {
          const status = await contentOfCall<StatusOutcome>({ token: restored.accessToken, name: Tool.Status, args: {} });
          expect(status.vectorBackfill.pendingSources).toBe(0);
        },
        { timeout: VECTOR_TIMEOUT_MILLISECONDS, interval: VECTOR_POLL_INTERVAL_MILLISECONDS },
      );
    },
    SETUP_TIMEOUT_MILLISECONDS,
  );
});
