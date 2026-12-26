import { BoundedBodyStatus } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { cappedResponseOf } from '../src/brain-response';
import { OUTPUT_TOO_LARGE_TEXT } from '../src/constants';
import { HttpStatus } from '../src/enums';

const CONTENT_TYPE = 'text/event-stream';
const EVENT_TEXT = 'event: message\n';

describe('cappedResponseOf', () => {
  it('returns the same status, headers and body for an output within the cap', async () => {
    const response = cappedResponseOf({
      response: new Response(EVENT_TEXT, { status: HttpStatus.Ok, headers: { 'content-type': CONTENT_TYPE } }),
      body: { status: BoundedBodyStatus.Complete, text: EVENT_TEXT },
    });
    expect(response.status).toBe(HttpStatus.Ok);
    expect(response.headers.get('content-type')).toBe(CONTENT_TYPE);
    expect(await response.text()).toBe(EVENT_TEXT);
  });

  it('answers an error instead of an output larger than the cap', async () => {
    const response = cappedResponseOf({ response: new Response('x'), body: { status: BoundedBodyStatus.Oversized } });
    expect(response.status).toBe(HttpStatus.InternalServerError);
    expect(await response.text()).toBe(OUTPUT_TOO_LARGE_TEXT);
  });

  it('returns the response untouched when it has no body', () => {
    const original = new Response(null, { status: HttpStatus.Ok });
    expect(cappedResponseOf({ response: original, body: null })).toBe(original);
  });
});
