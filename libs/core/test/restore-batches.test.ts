import { describe, expect, it } from 'vitest';
import { IMPORT_BATCH_MAX_BYTES, SHA256_HEX_LENGTH } from '../src/constants';
import { joinExportTextParts } from '../src/export-records';
import { importBatchBytes, restoreBatchesOf } from '../src/import-items';
import { recordSha256Of } from '../src/record-digest';
import type { RecordDigestPort } from '../src/record-digest-port';
import { restoreTextPartSchema } from '../src/restore-records';
import type { RestoreRecord } from '../src/types/restore-records.types';

const LENGTH_DIGEST: RecordDigestPort = {
  digestOf: async ({ text }) => String(text.length).padStart(SHA256_HEX_LENGTH, '0'),
  digestOfBytes: async ({ bytes }) => String(bytes.length).padStart(SHA256_HEX_LENGTH, '0'),
};

const LARGE_TEXT_UNIT = 'extrato ação 🙂 ';
const LARGE_TEXT_BYTES = 3 * 1024 * 1024;

function sourceWith({ text }: { text: string }): RestoreRecord {
  return { record: 'source', id: 'source-large', title: 'Extrato grande', text } as RestoreRecord;
}

describe('restoreBatchesOf', () => {
  it('keeps every batch within the byte budget and splits a large record into parts that join back to it', async () => {
    const text = LARGE_TEXT_UNIT.repeat(Math.ceil(LARGE_TEXT_BYTES / new TextEncoder().encode(LARGE_TEXT_UNIT).length));
    const batches = await restoreBatchesOf({ records: [sourceWith({ text })], digest: LENGTH_DIGEST });
    const parts = batches.flat().map((part) => restoreTextPartSchema.parse(part));

    expect(batches.every((batch) => importBatchBytes({ items: batch }) <= IMPORT_BATCH_MAX_BYTES || batch.length === 1)).toBe(true);
    expect(parts.length).toBeGreaterThan(1);
    const digest = await recordSha256Of({ record: sourceWith({ text }), digest: LENGTH_DIGEST });
    expect(parts.every((part) => part.recordSha256 === digest)).toBe(true);
    expect(joinExportTextParts({ records: parts }).map(({ recordSha256, ...record }) => record)).toEqual([sourceWith({ text })]);
  });

  it('leaves a record that fits in one batch whole', async () => {
    const record = sourceWith({ text: 'curto' });
    expect(await restoreBatchesOf({ records: [record], digest: LENGTH_DIGEST })).toEqual([[record]]);
  });
});
