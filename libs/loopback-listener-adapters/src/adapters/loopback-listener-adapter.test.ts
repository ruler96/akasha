import { ListenerLifetime, PortBinding, HTTP_CREATED_STATUS_CODE } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { nodeLoopbackListener } from './loopback-listener-adapter';

const LONG_MILLISECONDS = 60_000;
const SHORT_MILLISECONDS = 5;
const UNTIL_CLOSED_OBSERVATION_MILLISECONDS = 50;

describe('node loopback listener', () => {
  it('hands the listener a request with its url, headers and body, and sends back the reply', async () => {
    const received: { method: string; path: string; header: string | null; text: string; bytes: number[] }[] = [];
    const server = await nodeLoopbackListener()({
      lifetime: { kind: ListenerLifetime.TimesOut, timeoutMilliseconds: LONG_MILLISECONDS, onElapsed: () => undefined },
      binding: { kind: PortBinding.AnyFree },
      onRequest: async ({ method, url, headerOf, text, bytes }) => {
        received.push({ method, path: url.pathname, header: headerOf('x-probe'), text, bytes: [...bytes] });
        return { status: HTTP_CREATED_STATUS_CODE, text: 'stored' };
      },
    });
    try {
      const response = await fetch(`http://127.0.0.1:${server.port}/probe`, {
        method: 'POST',
        headers: { 'x-probe': 'yes' },
        body: 'payload',
      });
      expect(response.status).toBe(HTTP_CREATED_STATUS_CODE);
      expect(await response.text()).toBe('stored');
      expect(received).toEqual([
        { method: 'POST', path: '/probe', header: 'yes', text: 'payload', bytes: [...new TextEncoder().encode('payload')] },
      ]);
    } finally {
      server.close();
    }
  });

  it('keeps answering after the observation window when the lifetime is until closed', async () => {
    const server = await nodeLoopbackListener()({
      lifetime: { kind: ListenerLifetime.UntilClosed },
      binding: { kind: PortBinding.AnyFree },
      onRequest: async () => ({ status: HTTP_CREATED_STATUS_CODE, text: 'still here' }),
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, UNTIL_CLOSED_OBSERVATION_MILLISECONDS));
      const response = await fetch(`http://127.0.0.1:${server.port}/`);
      expect(await response.text()).toBe('still here');
    } finally {
      server.close();
    }
  });

  it('reports elapsed when a listener reaches its timeout', async () => {
    let markElapsed: () => void = () => undefined;
    const elapsed = new Promise<void>((resolve) => {
      markElapsed = resolve;
    });
    const server = await nodeLoopbackListener()({
      lifetime: { kind: ListenerLifetime.TimesOut, timeoutMilliseconds: SHORT_MILLISECONDS, onElapsed: markElapsed },
      binding: { kind: PortBinding.AnyFree },
      onRequest: async () => ({ status: HTTP_CREATED_STATUS_CODE, text: '' }),
    });
    await elapsed;
    server.close();
  });

  it('binds a free port when the binding is any free', async () => {
    const server = await nodeLoopbackListener()({
      lifetime: { kind: ListenerLifetime.UntilClosed },
      binding: { kind: PortBinding.AnyFree },
      onRequest: async () => ({ status: HTTP_CREATED_STATUS_CODE, text: '' }),
    });
    try {
      expect(server.port).toBeGreaterThan(0);
    } finally {
      server.close();
    }
  });

  it('answers on the port it was asked for when the binding is fixed', async () => {
    const probe = await nodeLoopbackListener()({
      lifetime: { kind: ListenerLifetime.UntilClosed },
      binding: { kind: PortBinding.AnyFree },
      onRequest: async () => ({ status: HTTP_CREATED_STATUS_CODE, text: '' }),
    });
    const fixedPort = probe.port;
    probe.close();
    const server = await nodeLoopbackListener()({
      lifetime: { kind: ListenerLifetime.UntilClosed },
      binding: { kind: PortBinding.Fixed, port: fixedPort },
      onRequest: async () => ({ status: HTTP_CREATED_STATUS_CODE, text: 'fixed' }),
    });
    try {
      expect(server.port).toBe(fixedPort);
      const response = await fetch(`http://127.0.0.1:${fixedPort}/`);
      expect(await response.text()).toBe('fixed');
    } finally {
      server.close();
    }
  });
});
