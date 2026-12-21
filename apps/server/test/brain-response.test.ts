import { describe, expect, it } from 'vitest';
import { cappedResponseOf } from '../src/brain-response';
import { BRAIN_OUTPUT_MAX_BYTES, OUTPUT_TOO_LARGE_TEXT } from '../src/constants';
import { HttpStatus } from '../src/enums';

const CONTENT_TYPE = 'text/event-stream';

describe('cappedResponseOf', () => {
  it('returns the same status, headers and body for an output within the cap', async () => {
    const response = await cappedResponseOf({
      response: new Response('event: message\n', { status: HttpStatus.Ok, headers: { 'content-type': CONTENT_TYPE } }),
    });
    expect(response.status).toBe(HttpStatus.Ok);
    expect(response.headers.get('content-type')).toBe(CONTENT_TYPE);
    expect(await response.text()).toBe('event: message\n');
  });

  it('answers an error instead of an output larger than the cap', async () => {
    const response = await cappedResponseOf({ response: new Response('x'.repeat(BRAIN_OUTPUT_MAX_BYTES + 1)) });
    expect(response.status).toBe(HttpStatus.InternalServerError);
    expect(await response.text()).toBe(OUTPUT_TOO_LARGE_TEXT);
  });
});
