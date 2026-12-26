import { BoundedBodyStatus } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { boundedBodyReaderOf } from '../../src/adapters/bounded-body-adapter';

const MAX_BYTES = 10;

describe('boundedBodyReaderOf', () => {
  it('reads the text of a response within the cap', async () => {
    const body = await boundedBodyReaderOf()({ response: new Response('abc'), maxBytes: MAX_BYTES });
    expect(body).toEqual({ status: BoundedBodyStatus.Complete, text: 'abc' });
  });

  it('reports a response larger than the cap as oversized', async () => {
    const body = await boundedBodyReaderOf()({ response: new Response('x'.repeat(MAX_BYTES + 1)), maxBytes: MAX_BYTES });
    expect(body).toEqual({ status: BoundedBodyStatus.Oversized });
  });

  it('answers null for a response without a body', async () => {
    const body = await boundedBodyReaderOf()({ response: new Response(null), maxBytes: MAX_BYTES });
    expect(body).toBeNull();
  });
});
