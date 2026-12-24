import { describe, expect, it } from 'vitest';
import {
  failureReasonOf,
  jsonLinesOf,
  manifestCountsMatchOf,
  manifestOf,
  recordHeadersOf,
  retryAfterMillisecondsOf,
} from '../scripts/cutover-rehearse-input';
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

describe('cutover rehearsal request failures', () => {
  it('names the network code of a failed request, and the message when there is no code', () => {
    const reset = new Error('fetch failed', { cause: Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }) });
    expect(failureReasonOf({ error: reset })).toBe('ECONNRESET');
    expect(failureReasonOf({ error: new Error('fetch failed') })).toBe('fetch failed');
    expect(failureReasonOf({ error: 'not an error' })).toBe('unknown failure');
  });

  it('waits for the seconds of Retry-After, and a minute when the header is missing or not a number', () => {
    expect(retryAfterMillisecondsOf({ response: new Response(null, { headers: { 'retry-after': '7' } }) })).toBe(7000);
    expect(retryAfterMillisecondsOf({ response: new Response(null) })).toBe(60000);
    expect(retryAfterMillisecondsOf({ response: new Response(null, { headers: { 'retry-after': 'soon' } }) })).toBe(60000);
  });
});
