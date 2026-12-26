import { BoundedBodyStatus } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { readBoundedText } from './bounded-text';

const ENCODER = new TextEncoder();

function streamOf({ chunks }: { chunks: string[] }): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(ENCODER.encode(chunk)));
      controller.close();
    },
  });
}

describe('readBoundedText', () => {
  it('returns the whole text when it fits the cap', async () => {
    const body = await readBoundedText({ stream: streamOf({ chunks: ['{"a"', ':1}'] }), maxBytes: 100 });
    expect(body).toEqual({ status: BoundedBodyStatus.Complete, text: '{"a":1}' });
  });

  it('reports oversized when the bytes pass the cap, even across chunks', async () => {
    const body = await readBoundedText({ stream: streamOf({ chunks: ['0123456789', '0123456789'] }), maxBytes: 15 });
    expect(body).toEqual({ status: BoundedBodyStatus.Oversized });
  });

  it('accepts a body of exactly the cap', async () => {
    const body = await readBoundedText({ stream: streamOf({ chunks: ['0123456789'] }), maxBytes: 10 });
    expect(body).toEqual({ status: BoundedBodyStatus.Complete, text: '0123456789' });
  });
});
