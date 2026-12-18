import { MediaJobStatus } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { extractionReportLines, runExtractionStatus } from './extraction-command';
import { createFakeImportServer, type FakeExtractionItem } from './fake-import-server';
import { SERVER_URL, TOKEN } from './fake-server';

const SESSION = { serverUrl: SERVER_URL, token: TOKEN };
const FAILED_SHA = 'a'.repeat(64);
const LARGE_SHA = 'b'.repeat(64);
const EXTRACTION_ITEMS: FakeExtractionItem[] = [
  {
    sourceId: 'source-scan-0001',
    sha256: FAILED_SHA,
    mime: 'application/pdf',
    status: MediaJobStatus.Failed,
    reason: 'vision model timed out',
  },
  { sourceId: 'source-clip-0002', sha256: LARGE_SHA, mime: 'video/mp4', status: MediaJobStatus.TooLarge, reason: null },
];

describe('akasha extraction', () => {
  it('prints the counts per status and the items that need action', async () => {
    const server = createFakeImportServer({ extractionItems: EXTRACTION_ITEMS });
    const report = await runExtractionStatus({ session: SESSION, fetcher: server.fetcher });
    expect(report.counts).toEqual({ pending: 0, done: 0, held: 0, failed: 1, rendered: 0, unsupported: 0, too_large: 1 });
    expect(extractionReportLines({ report })).toEqual([
      'extraction: pending 0, done 0, held 0, failed 1, rendered 0, unsupported 0, too_large 1',
      `failed source-scan-0001 ${FAILED_SHA} application/pdf: vision model timed out`,
      `too_large source-clip-0002 ${LARGE_SHA} video/mp4: no reason given`,
    ]);
  });

  it('reads a server that does not report preparesMedia as one that cannot prepare media', async () => {
    const report = await runExtractionStatus({ session: SESSION, fetcher: createFakeImportServer({}).fetcher });
    expect(report.preparesMedia).toBeUndefined();
    expect(extractionReportLines({ report })).toEqual([
      'extraction: pending 0, done 0, held 0, failed 0, rendered 0, unsupported 0, too_large 0',
    ]);
  });

  it('answers with nothing to act on when every input is searchable', async () => {
    const report = await runExtractionStatus({ session: SESSION, fetcher: createFakeImportServer({}).fetcher });
    expect(extractionReportLines({ report })).toEqual([
      'extraction: pending 0, done 0, held 0, failed 0, rendered 0, unsupported 0, too_large 0',
    ]);
  });
});
