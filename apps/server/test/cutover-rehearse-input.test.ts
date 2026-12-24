import { describe, expect, it } from 'vitest';
import { jsonLinesOf, manifestCountsMatchOf, manifestOf, recordHeadersOf } from '../scripts/cutover-rehearse-input';
import v1ExportFixture from './fixtures/v1-export-marta.json';
import recordsText from './fixtures/v1-export-marta-cli/records.jsonl?raw';
import manifestText from './fixtures/v1-export-marta-cli/manifest.json?raw';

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
});
