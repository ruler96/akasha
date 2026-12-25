import { DEFAULT_LOCALE, MEDIA_ATTENTION_LIST_LIMIT, MEDIA_PENDING_LIST_LIMIT, MediaJobStatus, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { extractionReportLines, runExtractionRetryFailed, runExtractionStatus } from './extraction-command';
import { createFakeImportServer, type FakeExtractionItem } from '../test/fakes/fake-import-server';
import { SILENT_PROGRESS, type ProgressState } from './progress';
import { SERVER_URL, TOKEN } from '../test/fakes/fake-server';

const SESSION = { serverUrl: SERVER_URL, token: TOKEN };
const FAILED_SHA = 'a'.repeat(64);
const LARGE_SHA = 'b'.repeat(64);
const AWAITING_SHA = 'c'.repeat(64);
const EXTRACTION_ITEMS: FakeExtractionItem[] = [
  {
    sourceId: 'source-scan-0001',
    sha256: FAILED_SHA,
    mime: 'application/pdf',
    status: MediaJobStatus.Failed,
    reason: 'vision model timed out',
    hold: null,
  },
  { sourceId: 'source-clip-0002', sha256: LARGE_SHA, mime: 'video/mp4', status: MediaJobStatus.TooLarge, reason: null, hold: null },
];
const HELD_REASON = 'sensitivity floor intimate above open box career';
const HELD_SHA = 'd'.repeat(64);
const HELD_ITEM: FakeExtractionItem = {
  sourceId: 'source-held-0004',
  sha256: HELD_SHA,
  mime: 'text/plain',
  status: MediaJobStatus.Held,
  reason: HELD_REASON,
  hold: { currentBox: 'career', floor: 'intimate', suggestedBox: 'work-intimate' },
};
const PAGED_HELD_COUNT = 60;
const EXTRACTION_PAGE_SIZE = 50;

describe('akasha extraction', () => {
  it('prints the counts per status and the items that need action', async () => {
    const server = createFakeImportServer({ extractionItems: EXTRACTION_ITEMS });
    const report = await runExtractionStatus({ session: SESSION, fetcher: server.fetcher, progress: SILENT_PROGRESS });
    expect(report.counts).toEqual({ pending: 0, done: 0, held: 0, failed: 1, rendered: 0, unsupported: 0, too_large: 1 });
    expect(extractionReportLines({ report, locale: DEFAULT_LOCALE })).toEqual([
      'extraction: pending 0, done 0, held 0, failed 1, rendered 0, unsupported 0, too_large 1, awaiting attachment 0',
      `failed source-scan-0001 ${FAILED_SHA} application/pdf: vision model timed out`,
      `too_large source-clip-0002 ${LARGE_SHA} video/mp4: no reason given`,
    ]);
  });

  it('shows a held item with its current box, its floor and the box that fits it', async () => {
    const server = createFakeImportServer({ extractionItems: [HELD_ITEM] });
    const report = await runExtractionStatus({ session: SESSION, fetcher: server.fetcher, progress: SILENT_PROGRESS });
    expect(extractionReportLines({ report, locale: DEFAULT_LOCALE })).toEqual([
      'extraction: pending 0, done 0, held 1, failed 0, rendered 0, unsupported 0, too_large 0, awaiting attachment 0',
      `held source-held-0004 ${HELD_SHA} text/plain: ${HELD_REASON}; box career, floor intimate, box that fits: work-intimate`,
    ]);
  });

  it('says that no visible box fits a held item when none does', async () => {
    const server = createFakeImportServer({
      extractionItems: [{ ...HELD_ITEM, hold: { currentBox: 'career', floor: 'intimate', suggestedBox: null } }],
    });
    const report = await runExtractionStatus({ session: SESSION, fetcher: server.fetcher, progress: SILENT_PROGRESS });
    expect(extractionReportLines({ report, locale: DEFAULT_LOCALE })[1]).toContain('box that fits: no visible box fits');
  });

  it('pages through every item when there are more than one page, and lists all of them', async () => {
    const heldItems = Array.from({ length: PAGED_HELD_COUNT }, (_, index) => ({
      ...HELD_ITEM,
      sourceId: `source-held-${index}`,
      sha256: String(index).padStart(64, '0'),
    }));
    const server = createFakeImportServer({ extractionItems: heldItems });
    const report = await runExtractionStatus({ session: SESSION, fetcher: server.fetcher, progress: SILENT_PROGRESS });
    expect(report.items).toHaveLength(PAGED_HELD_COUNT);
    expect(report.counts.held).toBe(PAGED_HELD_COUNT);
    expect(server.calls.filter((call) => call.name === Tool.ExtractionStatus)).toHaveLength(2);
  });

  it('reports the items read against the total while it pages', async () => {
    const heldItems = Array.from({ length: PAGED_HELD_COUNT }, (_, index) => ({
      ...HELD_ITEM,
      sourceId: `source-held-${index}`,
      sha256: String(index).padStart(64, '0'),
    }));
    const server = createFakeImportServer({ extractionItems: heldItems });
    const states: ProgressState[] = [];
    await runExtractionStatus({
      session: SESSION,
      fetcher: server.fetcher,
      progress: {
        update: (state) => {
          states.push(state);
        },
      },
    });
    expect(states.map(({ done, total }) => ({ done, total }))).toEqual([
      { done: EXTRACTION_PAGE_SIZE, total: PAGED_HELD_COUNT },
      { done: PAGED_HELD_COUNT, total: PAGED_HELD_COUNT },
    ]);
  });

  it('reports how many jobs the retry queued', async () => {
    const server = createFakeImportServer({ extractionItems: EXTRACTION_ITEMS });
    const states: ProgressState[] = [];
    await runExtractionRetryFailed({
      session: SESSION,
      fetcher: server.fetcher,
      progress: {
        update: (state) => {
          states.push(state);
        },
      },
    });
    expect(states.map(({ done, total }) => ({ done, total }))).toEqual([{ done: 1, total: 1 }]);
  });

  it('lists every source whose full text waits for its attachment when they run past one page', async () => {
    const awaiting = Array.from({ length: MEDIA_ATTENTION_LIST_LIMIT + 10 }, (_, index) => ({
      sourceId: `source-awaiting-${index}`,
      sha256: String(index).padStart(64, '0'),
    }));
    const server = createFakeImportServer({ awaitingAttachment: awaiting });
    const report = await runExtractionStatus({ session: SESSION, fetcher: server.fetcher, progress: SILENT_PROGRESS });
    expect(report.awaitingAttachment).toEqual(awaiting);
  });

  it('lists every pending job with the reason it waits for and its next attempt, across pages', async () => {
    const pending = Array.from({ length: MEDIA_PENDING_LIST_LIMIT + 10 }, (_, index) => ({
      sourceId: `source-pending-${index}`,
      sha256: String(index).padStart(64, '0'),
      mime: 'image/png',
      reason: 'Queued for extraction',
      nextAttemptAt: '2026-12-21T12:00:00.000Z',
    }));
    const server = createFakeImportServer({ pending });
    const report = await runExtractionStatus({ session: SESSION, fetcher: server.fetcher, progress: SILENT_PROGRESS });
    expect(report.pending).toEqual(pending);
    expect(extractionReportLines({ report, locale: DEFAULT_LOCALE })).toContain(
      `pending source-pending-0 ${String(0).padStart(64, '0')} image/png: Queued for extraction, next attempt 2026-12-21T12:00:00.000Z`,
    );
  });

  it('counts and lists the sources whose full text still waits for its attachment', async () => {
    const server = createFakeImportServer({ awaitingAttachment: [{ sourceId: 'source-long-0003', sha256: AWAITING_SHA }] });
    const report = await runExtractionStatus({ session: SESSION, fetcher: server.fetcher, progress: SILENT_PROGRESS });
    expect(extractionReportLines({ report, locale: DEFAULT_LOCALE })).toEqual([
      'extraction: pending 0, done 0, held 0, failed 0, rendered 0, unsupported 0, too_large 0, awaiting attachment 1',
      `awaiting attachment source-long-0003 ${AWAITING_SHA}: its full text is not attached yet`,
    ]);
  });

  it('reads a server that does not report preparesMedia as one that cannot prepare media', async () => {
    const report = await runExtractionStatus({ session: SESSION, fetcher: createFakeImportServer({}).fetcher, progress: SILENT_PROGRESS });
    expect(report.preparesMedia).toBeUndefined();
    expect(extractionReportLines({ report, locale: DEFAULT_LOCALE })).toEqual([
      'extraction: pending 0, done 0, held 0, failed 0, rendered 0, unsupported 0, too_large 0, awaiting attachment 0',
    ]);
  });

  it('answers with nothing to act on when every input is searchable', async () => {
    const report = await runExtractionStatus({ session: SESSION, fetcher: createFakeImportServer({}).fetcher, progress: SILENT_PROGRESS });
    expect(extractionReportLines({ report, locale: DEFAULT_LOCALE })).toEqual([
      'extraction: pending 0, done 0, held 0, failed 0, rendered 0, unsupported 0, too_large 0, awaiting attachment 0',
    ]);
  });

  it('asks the server to re-run the failed jobs and says how many it queued', async () => {
    const server = createFakeImportServer({ extractionItems: EXTRACTION_ITEMS });
    const report = await runExtractionRetryFailed({ session: SESSION, fetcher: server.fetcher, progress: SILENT_PROGRESS });
    expect(report).toEqual({ retried: 1 });
    expect(server.calls.filter((call) => call.name === Tool.ExtractionRetryFailed)).toHaveLength(1);
  });
});
