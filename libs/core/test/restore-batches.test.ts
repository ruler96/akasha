import { describe, expect, it } from 'vitest';
import { IMPORT_BATCH_MAX_BYTES } from '../src/constants';
import { joinExportTextParts } from '../src/export-records';
import { importBatchBytes, restoreBatchesOf } from '../src/import-items';
import type { RestoreRecord } from '../src/restore-records';

const LARGE_TEXT_UNIT = 'extrato ação 🙂 ';
const LARGE_TEXT_BYTES = 3 * 1024 * 1024;

function sourceWith({ text }: { text: string }): RestoreRecord {
  return { record: 'source', id: 'source-large', title: 'Extrato grande', text } as RestoreRecord;
}

describe('restoreBatchesOf', () => {
  it('keeps every batch within the byte budget and splits a large record into parts that join back to it', () => {
    const text = LARGE_TEXT_UNIT.repeat(Math.ceil(LARGE_TEXT_BYTES / new TextEncoder().encode(LARGE_TEXT_UNIT).length));
    const batches = restoreBatchesOf({ records: [sourceWith({ text })] });
    const parts = batches.flat();

    expect(batches.every((batch) => importBatchBytes({ items: batch }) <= IMPORT_BATCH_MAX_BYTES || batch.length === 1)).toBe(true);
    expect(parts.length).toBeGreaterThan(1);
    expect(joinExportTextParts({ records: parts })).toEqual([sourceWith({ text })]);
  });

  it('leaves a record that fits in one batch whole', () => {
    const record = sourceWith({ text: 'curto' });
    expect(restoreBatchesOf({ records: [record] })).toEqual([[record]]);
  });
});
