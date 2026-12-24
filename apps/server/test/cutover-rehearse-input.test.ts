import { describe, expect, it } from 'vitest';
import {
  BATCH_INTERVAL_MILLISECONDS,
  failureReasonOf,
  paceMillisecondsOf,
  jsonLinesOf,
  manifestCountsMatchOf,
  manifestOf,
  recordHeadersOf,
  retryAfterMillisecondsOf,
  RetryableRequestError,
  sendWithRetriesOf,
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

const BATCH_LABEL = 'Batch 1 of 2';
const RETRY_LIMIT = 3;
const RESET_FAILURES = 2;
const RESET_MESSAGE = 'restore_records request of 743726 bytes failed: ECONNRESET';
const ANSWER = 'answered';

describe('sendWithRetriesOf', () => {
  it('sends the same batch again after two resets and returns the answer of the third call', async () => {
    let calls = 0;
    const messages: string[] = [];
    const send = async (): Promise<string> => {
      calls += 1;
      if (calls <= RESET_FAILURES) throw new RetryableRequestError(RESET_MESSAGE);
      return ANSWER;
    };
    await expect(
      sendWithRetriesOf({ send, label: BATCH_LABEL, retryLimit: RETRY_LIMIT, log: (message) => messages.push(message) }),
    ).resolves.toBe(ANSWER);
    expect(calls).toBe(RESET_FAILURES + 1);
    expect(messages).toHaveLength(RESET_FAILURES);
  });

  it('gives up after the retry limit and names the number of attempts', async () => {
    let calls = 0;
    const send = async (): Promise<string> => {
      calls += 1;
      throw new RetryableRequestError(RESET_MESSAGE);
    };
    await expect(sendWithRetriesOf({ send, label: BATCH_LABEL, retryLimit: RETRY_LIMIT, log: () => undefined })).rejects.toThrow(
      `${BATCH_LABEL} failed after ${RETRY_LIMIT + 1} attempts: ${RESET_MESSAGE}`,
    );
    expect(calls).toBe(RETRY_LIMIT + 1);
  });

  it('does not send again a failure that is not retryable', async () => {
    let calls = 0;
    const send = async (): Promise<string> => {
      calls += 1;
      throw new Error('Restore needs an empty brain');
    };
    await expect(sendWithRetriesOf({ send, label: BATCH_LABEL, retryLimit: RETRY_LIMIT, log: () => undefined })).rejects.toThrow(
      'Restore needs an empty brain',
    );
    expect(calls).toBe(1);
  });
});

describe('cutover rehearsal pacing', () => {
  it('waits out the rest of the batch interval when a batch was faster', () => {
    expect(paceMillisecondsOf({ elapsedMilliseconds: 100 })).toBe(BATCH_INTERVAL_MILLISECONDS - 100);
  });

  it('does not wait when a batch took the whole interval or longer', () => {
    expect(paceMillisecondsOf({ elapsedMilliseconds: BATCH_INTERVAL_MILLISECONDS })).toBe(0);
    expect(paceMillisecondsOf({ elapsedMilliseconds: BATCH_INTERVAL_MILLISECONDS + 5 })).toBe(0);
  });
});
