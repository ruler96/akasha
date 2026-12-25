import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AgentRole,
  DEFAULT_LOCALE,
  Domain,
  LocaleSource,
  MediaType,
  OVERDUE_WINDOW_DAYS,
  Sensitivity,
  subtractDays,
  Tool,
} from '@akasha/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser, type SignedInBrowser } from './browser';
import { DIRECTORY_PREFIX, SERVER_ORIGIN } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect, type Connection } from './oauth';
import { AiMode, directoryRowsOf, migrateDatabase, startServer, type RunningServer } from './server';
import { e2ePorts } from './e2e-ports';

const FAR_FROM_UTC_TIME_ZONES = ['Pacific/Kiritimati', 'Pacific/Pago_Pago'];
const BOX = { slug: 'prazos', name: 'Prazos', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const COMMITMENT_OWNER = 'Ana';
const COMMITMENT = 'Entregar o relatório';
const COMMITMENT_TEXT = 'Ana vai entregar o relatório no prazo.';

type ListedCommitment = { dueDate: string };
type BriefToday = { today: string };
type OwnerLocaleRow = { locale_source: LocaleSource; time_zone_source: LocaleSource };

let directory: string;
let server: RunningServer;
let browser: SignedInBrowser;
let owner: Connection;

function listedInOpenCommitments({ due }: { due: string }): Promise<boolean> {
  return contentOfCall<ListedCommitment[]>({ token: owner.accessToken, name: Tool.OpenCommitments, args: {}, ports: e2ePorts }).then(
    (rows) => rows.some((row) => row.dueDate === due),
  );
}

function listedInBrief({ due }: { due: string }): Promise<boolean> {
  return contentOfCall<{ openCommitments: ListedCommitment[] }>({
    token: owner.accessToken,
    name: Tool.Brief,
    args: {},
    ports: e2ePorts,
  }).then(({ openCommitments }) => openCommitments.some((row) => row.dueDate === due));
}

function ownerTodayOf(): Promise<string> {
  return contentOfCall<BriefToday>({ token: owner.accessToken, name: Tool.Brief, args: {}, ports: e2ePorts }).then(({ today }) => today);
}

async function zoneMovingTheDayOf({ today }: { today: string }): Promise<{ timeZone: string; todayAfter: string }> {
  for (const timeZone of FAR_FROM_UTC_TIME_ZONES) {
    const confirmed = await contentOfCall<{ locale: string; timeZone: string }>({
      token: owner.accessToken,
      name: Tool.SetUserLocale,
      args: { locale: DEFAULT_LOCALE, timeZone },
      ports: e2ePorts,
    });
    expect(confirmed).toEqual({ locale: DEFAULT_LOCALE, timeZone });
    const todayAfter = await ownerTodayOf();
    if (todayAfter !== today) return { timeZone, todayAfter };
  }
  throw new Error('no far zone moves the owner day away from the browser zone right now');
}

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  migrateDatabase({ directory, ports: e2ePorts });
  server = await startServer({ directory, ai: AiMode.Local, ports: e2ePorts });
  browser = await openBrowser();
  const mcpAddress = await enrollPasskey({
    page: browser.page,
    inviteAddress: await createInvite({ directory, label: 'e2e owner day', ports: e2ePorts }),
  });
  expect(mcpAddress).toBe(`${SERVER_ORIGIN}/mcp`);
  owner = await connect({ page: browser.page, role: AgentRole.Owner, ports: e2ePorts });
});

afterAll(async () => {
  await browser.browser.close();
  await server.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('owner locale and time zone', () => {
  it('captures the browser language and zone at invite acceptance', () => {
    const [row] = directoryRowsOf<OwnerLocaleRow>({
      directory,
      sql: 'SELECT locale_source, time_zone_source FROM owners',
      ports: e2ePorts,
    });
    expect(row).toEqual({ locale_source: LocaleSource.Browser, time_zone_source: LocaleSource.Browser });
  });

  it('moves the overdue window of brief and open_commitments to the owner day after set_user_locale', async () => {
    const beforeToday = await ownerTodayOf();
    const due = subtractDays({ iso: beforeToday, days: OVERDUE_WINDOW_DAYS });
    await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: BOX, ports: e2ePorts });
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
      ports: e2ePorts,
    });
    const listedBefore = [await listedInOpenCommitments({ due }), await listedInBrief({ due })];
    const { todayAfter } = await zoneMovingTheDayOf({ today: beforeToday });
    const listedAfter = [await listedInOpenCommitments({ due }), await listedInBrief({ due })];
    const isListedAfter = todayAfter <= beforeToday;
    expect(listedBefore).toEqual([true, true]);
    expect(listedAfter).toEqual([isListedAfter, isListedAfter]);
    const [row] = directoryRowsOf<OwnerLocaleRow>({
      directory,
      sql: 'SELECT locale_source, time_zone_source FROM owners',
      ports: e2ePorts,
    });
    expect(row).toEqual({ locale_source: LocaleSource.OwnerSet, time_zone_source: LocaleSource.OwnerSet });
  });
});
