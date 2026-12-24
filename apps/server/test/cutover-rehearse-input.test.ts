import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { EnrichmentStatus, restoreBatchesOf, restoreLegacyRecordSchema } from '@akasha/core';
import { jsonLinesOf, manifestCountsMatchOf, manifestOf, oversizedRecordsOf, recordHeadersOf } from '../scripts/cutover-rehearse-input';
import v1ExportFixture from './fixtures/v1-export-marta.json';
import recordsText from './fixtures/v1-export-marta-cli/records.jsonl?raw';
import manifestText from './fixtures/v1-export-marta-cli/manifest.json?raw';

const LARGE_SOURCE_TEXT_BYTES = 2 * 1024 * 1024;
const RESTORE_REQUEST_BYTE_BUDGET_TEST = 1024 * 1024;

describe('cutover rehearsal input from an akasha export directory', () => {
  it('reads every record line of the records file in order', () => {
    expect(jsonLinesOf({ text: recordsText })).toEqual(v1ExportFixture);
  });

  it('accepts a records file whose kind counts equal the manifest counts', () => {
    const manifest = manifestOf({ text: manifestText });
    expect(manifestCountsMatchOf({ manifest, headers: recordHeadersOf({ text: recordsText }) })).toBe(true);
  });

  it('refuses a records file that lost a line', () => {
    const manifest = manifestOf({ text: manifestText });
    const headers = recordHeadersOf({ text: recordsText }).slice(1);
    expect(manifestCountsMatchOf({ manifest, headers })).toBe(false);
  });

  it('lists the records file with its byte count in the manifest', () => {
    const manifest = manifestOf({ text: manifestText });
    expect(manifest.files).toEqual([
      expect.objectContaining({ path: 'records.jsonl', bytes: new TextEncoder().encode(recordsText).byteLength }),
    ]);
  });

  it('batches a large source alone and flags it as too large for one restore request', () => {
    const legacyRecords = z.array(restoreLegacyRecordSchema).parse(jsonLinesOf({ text: recordsText }));
    const fixtureSource = legacyRecords.find((record) => record.record === 'source');
    if (fixtureSource === undefined) throw new Error('Fixture without a source');
    const largeSource = restoreLegacyRecordSchema.parse({
      ...fixtureSource,
      id: 'source-large',
      text: 'x'.repeat(LARGE_SOURCE_TEXT_BYTES),
      queueStatus: EnrichmentStatus.Pending,
      queuedAt: '2026-12-01',
    });
    const records = [...legacyRecords, largeSource];
    const batches = restoreBatchesOf({ records });
    expect(batches.find((batch) => batch.includes(largeSource))).toEqual([largeSource]);
    expect(oversizedRecordsOf({ records, maxBytes: RESTORE_REQUEST_BYTE_BUDGET_TEST })).toEqual([largeSource]);
  });
});
