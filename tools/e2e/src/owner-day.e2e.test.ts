import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AgentRole,
  DEFAULT_LOCALE,
  DEFAULT_TIME_ZONE,
  Domain,
  localDayOf,
  LocaleSource,
  MediaType,
  OVERDUE_WINDOW_DAYS,
  Sensitivity,
  subtractDays,
  systemClock,
  Tool,
} from '@akasha/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser, type SignedInBrowser } from './browser';
import { DIRECTORY_PREFIX, SERVER_ORIGIN } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect, type Connection } from './oauth';
import { AiMode, directoryRowsOf, migrateDatabase, startServer, type RunningServer } from './server';

const FAR_FROM_UTC_TIME_ZONES = ['Pacific/Kiritimati', 'Pacific/Pago_Pago'];
const BEHIND_UTC_DUE_OFFSET_DAYS = 1;
const BOX = { slug: 'prazos', name: 'Prazos', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const COMMITMENT_OWNER = 'Ana';
const COMMITMENT = 'Entregar o relatório';
const COMMITMENT_TEXT = 'Ana vai entregar o relatório no prazo.';

type ListedCommitment = { dueDate: string };
type OwnerLocaleRow = { locale_source: LocaleSource; time_zone_source: LocaleSource };

let directory: string;
let server: RunningServer;
let browser: SignedInBrowser;
let owner: Connection;

function listedInOpenCommitments({ due }: { due: string }): Promise<boolean> {
  return contentOfCall<ListedCommitment[]>({ token: owner.accessToken, name: Tool.OpenCommitments, args: {} }).then((rows) =>
    rows.some((row) => row.dueDate === due),
  );
}

function listedInBrief({ due }: { due: string }): Promise<boolean> {
  return contentOfCall<{ openCommitments: ListedCommitment[] }>({ token: owner.accessToken, name: Tool.Brief, args: {} }).then(
    ({ openCommitments }) => openCommitments.some((row) => row.dueDate === due),
  );
}

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  migrateDatabase({ directory });
  server = await startServer({ directory, ai: AiMode.Local });
  browser = await openBrowser();
  const mcpAddress = await enrollPasskey({ page: browser.page, inviteAddress: await createInvite({ directory, label: 'e2e owner day' }) });
  expect(mcpAddress).toBe(`${SERVER_ORIGIN}/mcp`);
  owner = await connect({ page: browser.page, role: AgentRole.Owner });
});

afterAll(async () => {
  await browser.browser.close();
  await server.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('owner locale and time zone', () => {
  it('captures the browser language and zone at invite acceptance', () => {
    const [row] = directoryRowsOf<OwnerLocaleRow>({ directory, sql: 'SELECT locale_source, time_zone_source FROM owners' });
    expect(row).toEqual({ locale_source: LocaleSource.Browser, time_zone_source: LocaleSource.Browser });
  });

  it('moves the overdue window of brief and open_commitments to the owner day after set_user_locale', async () => {
    const now = systemClock.now();
    const utcToday = localDayOf({ milliseconds: now, timeZone: DEFAULT_TIME_ZONE });
    const timeZone = FAR_FROM_UTC_TIME_ZONES.find((zone) => localDayOf({ milliseconds: now, timeZone: zone }) !== utcToday);
    if (timeZone === undefined) throw new Error('no far zone has a different day than UTC right now');
    const isLocalBehindUtc = localDayOf({ milliseconds: now, timeZone }) < utcToday;
    const due = subtractDays({ iso: utcToday, days: OVERDUE_WINDOW_DAYS + (isLocalBehindUtc ? BEHIND_UTC_DUE_OFFSET_DAYS : 0) });
    await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: BOX });
    await contentOfCall({
      token: owner.accessToken,
      name: Tool.Remember,
      args: {
        text: COMMITMENT_TEXT,
        sourceType: MediaType.Note,
        title: 'Prazo do relatório',
        model: 'e2e',
        box: BOX.slug,
        domain: BOX.domain,
        sensitivity: BOX.sensitivity,
        classification: {
          facts: [],
          people: [{ canonical: COMMITMENT_OWNER, mention: COMMITMENT_OWNER }],
          dates: [],
          commitments: [{ who: COMMITMENT_OWNER, what: COMMITMENT, due }],
        },
      },
    });
    const listedBefore = [await listedInOpenCommitments({ due }), await listedInBrief({ due })];
    const confirmed = await contentOfCall<{ locale: string; timeZone: string }>({
      token: owner.accessToken,
      name: Tool.SetUserLocale,
      args: { locale: DEFAULT_LOCALE, timeZone },
    });
    expect(confirmed).toEqual({ locale: DEFAULT_LOCALE, timeZone });
    const listedAfter = [await listedInOpenCommitments({ due }), await listedInBrief({ due })];
    expect(listedBefore).toEqual([!isLocalBehindUtc, !isLocalBehindUtc]);
    expect(listedAfter).toEqual([isLocalBehindUtc, isLocalBehindUtc]);
    const [row] = directoryRowsOf<OwnerLocaleRow>({ directory, sql: 'SELECT locale_source, time_zone_source FROM owners' });
    expect(row).toEqual({ locale_source: LocaleSource.OwnerSet, time_zone_source: LocaleSource.OwnerSet });
  });
});
