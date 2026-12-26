import { HTTP_BAD_REQUEST_STATUS_CODE, HTTP_FORBIDDEN_STATUS_CODE, HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE } from '@akasha/core';
import { testWorker } from './adapters/test-worker';
import { describe, expect, it } from 'vitest';
import { REGISTER_ROUTE, REQUEST_BODY_MAX_BYTES, TOKEN_ROUTE } from '../src/constants';
import { boundedRequestOf } from '../src/request-body';
import {
  authorizationUrl,
  browserHeaders,
  generateVerifierPair,
  ORIGIN_ADDRESS,
  registerClient,
  RESOURCE_ADDRESS,
  routeOf,
} from './client';
import { seedOpenInvite } from './invite-client';

const CHUNK_COUNT = 1000;
const CHUNK_BYTES = 1024;
const DECLARED_BYTES = 10;
const BYTE_VALUES = 256;
const OVERSIZED_BODY = 'x'.repeat(REQUEST_BODY_MAX_BYTES + 1);
const LIMIT_BODY = 'x'.repeat(REQUEST_BODY_MAX_BYTES);

async function authorizeOptionsUrl(): Promise<string> {
  const { challenge } = await generateVerifierPair();
  const url = authorizationUrl({ clientId: await registerClient(), challenge, resource: RESOURCE_ADDRESS });
  return routeOf({ url, route: '/authorize/options' });
}

function postWith({ url, body }: { url: string; body: BodyInit }): Promise<Response> {
  return testWorker.fetch(url, { method: 'POST', headers: browserHeaders({ origin: ORIGIN_ADDRESS }), body });
}

function streamOf({ chunkCount, onPull }: { chunkCount: number; onPull: () => void }): ReadableStream<Uint8Array> {
  let sent = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      onPull();
      sent += 1;
      controller.enqueue(new Uint8Array(CHUNK_BYTES));
      if (sent === chunkCount) controller.close();
    },
  });
}

describe('bodies of the public routes are size capped', () => {
  it('answers 413 to a body above the cap on authorize, invite, token and register', async () => {
    const { token } = await seedOpenInvite({ ownerId: null });
    const urls = [
      await authorizeOptionsUrl(),
      `${ORIGIN_ADDRESS}/invite/${token}/options`,
      `${ORIGIN_ADDRESS}${TOKEN_ROUTE}`,
      `${ORIGIN_ADDRESS}${REGISTER_ROUTE}`,
    ];
    const responses = await Promise.all(urls.map((url) => postWith({ url, body: OVERSIZED_BODY })));
    expect(responses.map((response) => response.status)).toEqual(urls.map(() => HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE));
  });

  it('serves a body exactly at the cap to the route, which then refuses it as invalid', async () => {
    const response = await postWith({ url: await authorizeOptionsUrl(), body: LIMIT_BODY });
    expect(response.status).toBe(HTTP_BAD_REQUEST_STATUS_CODE);
  });

  it('answers 413 to an oversized body whose length is not declared', async () => {
    const stream = streamOf({ chunkCount: CHUNK_COUNT, onPull: () => undefined });
    const response = await testWorker.fetch(await authorizeOptionsUrl(), {
      method: 'POST',
      headers: browserHeaders({ origin: ORIGIN_ADDRESS }),
      body: stream,
      duplex: 'half',
    } as RequestInit);
    expect(response.status).toBe(HTTP_PAYLOAD_TOO_LARGE_STATUS_CODE);
  });

  it('keeps refusing a post without an origin before reading anything', async () => {
    const response = await testWorker.fetch(await authorizeOptionsUrl(), {
      method: 'POST',
      body: '{}',
      headers: { 'content-type': 'application/json' },
    });
    expect(response.status).toBe(HTTP_FORBIDDEN_STATUS_CODE);
  });
});

describe('boundedRequestOf', () => {
  it('rebuilds a body at the cap delivered one byte at a time, byte for byte', async () => {
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array([sent % BYTE_VALUES]));
        sent += 1;
        if (sent === REQUEST_BODY_MAX_BYTES) controller.close();
      },
    });
    const request = new Request(ORIGIN_ADDRESS, { method: 'POST', body: stream, duplex: 'half' } as RequestInit);
    const bounded = await boundedRequestOf({ request, maxBytes: REQUEST_BODY_MAX_BYTES });
    if (bounded === null) throw new Error('Body within the cap was refused');
    const received = new Uint8Array(await bounded.arrayBuffer());
    expect(received).toHaveLength(REQUEST_BODY_MAX_BYTES);
    expect(received.every((byte, index) => byte === index % BYTE_VALUES)).toBe(true);
  });

  it('stops reading a body that is larger than the length it declared', async () => {
    let pulls = 0;
    const request = new Request(ORIGIN_ADDRESS, {
      method: 'POST',
      headers: { 'content-length': String(DECLARED_BYTES) },
      body: streamOf({ chunkCount: CHUNK_COUNT, onPull: () => (pulls += 1) }),
      duplex: 'half',
    } as RequestInit);
    expect(await boundedRequestOf({ request, maxBytes: REQUEST_BODY_MAX_BYTES })).toBeNull();
    expect(pulls).toBeLessThan(CHUNK_COUNT);
  });

  it('refuses a declared length above the cap without reading the body', async () => {
    let pulls = 0;
    const request = new Request(ORIGIN_ADDRESS, {
      method: 'POST',
      headers: { 'content-length': String(REQUEST_BODY_MAX_BYTES + 1) },
      body: streamOf({ chunkCount: CHUNK_COUNT, onPull: () => (pulls += 1) }),
      duplex: 'half',
    } as RequestInit);
    expect(await boundedRequestOf({ request, maxBytes: REQUEST_BODY_MAX_BYTES })).toBeNull();
    expect(pulls).toBeLessThanOrEqual(1);
  });

  it('passes a request without a body and rebuilds one within the cap', async () => {
    const bodiless = new Request(ORIGIN_ADDRESS, { method: 'GET' });
    expect(await boundedRequestOf({ request: bodiless, maxBytes: REQUEST_BODY_MAX_BYTES })).toBe(bodiless);
    const small = new Request(ORIGIN_ADDRESS, { method: 'POST', headers: { 'content-length': '5' }, body: 'hello' });
    const bounded = await boundedRequestOf({ request: small, maxBytes: REQUEST_BODY_MAX_BYTES });
    expect(await bounded?.text()).toBe('hello');
  });

  it('reads a body without a declared length, as HTTP/2 clients send it, through the cap', async () => {
    const undeclared = new Request(ORIGIN_ADDRESS, {
      method: 'POST',
      body: streamOf({ chunkCount: 1, onPull: () => undefined }),
      duplex: 'half',
    } as RequestInit);
    expect(undeclared.headers.get('content-length')).toBeNull();
    expect(await boundedRequestOf({ request: undeclared, maxBytes: REQUEST_BODY_MAX_BYTES })).not.toBeNull();
  });

  it('stops reading an oversized body without a declared length', async () => {
    let pulls = 0;
    const request = new Request(ORIGIN_ADDRESS, {
      method: 'POST',
      body: streamOf({ chunkCount: CHUNK_COUNT, onPull: () => (pulls += 1) }),
      duplex: 'half',
    } as RequestInit);
    expect(await boundedRequestOf({ request, maxBytes: REQUEST_BODY_MAX_BYTES })).toBeNull();
    expect(pulls).toBeLessThan(CHUNK_COUNT);
  });
});
