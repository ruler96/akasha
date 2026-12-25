import { describe, expect, it } from 'vitest';
import { ExportRecordKind } from '../src/export-records';
import type { ExportRecord } from '../src/types/export-records.types';
import { RECORD_IDENTITY_FIELDS, restoreIdentityOf } from '../src/restore-identity';
import { LegacyExportRecordKind } from '../src/restore-records';

describe('restore identity', () => {
  it('names the fields of the identity of every restorable kind', () => {
    const kinds = [...Object.values(ExportRecordKind), ...Object.values(LegacyExportRecordKind)];
    expect(kinds.filter((kind) => RECORD_IDENTITY_FIELDS[kind].length === 0)).toEqual([]);
  });

  it('gives a source with a string id the same identity for the same id and another for another id', () => {
    const sourceA: ExportRecord = { record: ExportRecordKind.Source, id: 'source-a', title: 'Extrato' };
    const sourceOther: ExportRecord = { ...sourceA, title: 'Outro' };
    const sourceB: ExportRecord = { ...sourceA, id: 'source-b' };
    expect(restoreIdentityOf({ record: sourceA })).toBe(restoreIdentityOf({ record: sourceOther }));
    expect(restoreIdentityOf({ record: sourceA })).not.toBe(restoreIdentityOf({ record: sourceB }));
  });

  it('gives a record without its identity fields no identity', () => {
    expect(restoreIdentityOf({ record: { record: ExportRecordKind.Source } })).toBeNull();
  });
});
