import { ListenerLifetime, PortBinding } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { nodeLoopbackListener } from './loopback-listener-adapter';

const HTTP_CREATED = 201;
const LONG_MILLISECONDS = 60_000;
const SHORT_MILLISECONDS = 5;
const UNTIL_CLOSED_OBSERVATION_MILLISECONDS = 50;

describe('node loopback listener', () => {
  it('hands the listener a request with its url, headers and body, and sends back the reply', async () => {
    const received: { path: string; header: string | null; text: string }[] = [];
    const server = await nodeLoopbackListener()({
      lifetime: { kind: ListenerLifetime.TimesOut, timeoutMilliseconds: LONG_MILLISECONDS },
      binding: { kind: PortBinding.AnyFree },
      onElapsed: () => undefined,
      onRequest: async ({ url, headerOf, text }) => {
        received.push({ path: url.pathname, header: headerOf('x-probe'), text });
        return { status: HTTP_CREATED, text: 'stored' };
      },
    });
    try {
      const response = await fetch(`http://127.0.0.1:${server.port}/probe`, {
        method: 'POST',
        headers: { 'x-probe': 'yes' },
        body: 'payload',
      });
      expect(response.status).toBe(HTTP_CREATED);
      expect(await response.text()).toBe('stored');
      expect(received).toEqual([{ path: '/probe', header: 'yes', text: 'payload' }]);
    } finally {
      server.close();
    }
  });

  it('never reports elapsed for a listener whose lifetime is until closed', async () => {
    let elapsed = false;
    const server = await nodeLoopbackListener()({
      lifetime: { kind: ListenerLifetime.UntilClosed },
      binding: { kind: PortBinding.AnyFree },
      onElapsed: () => {
        elapsed = true;
      },
      onRequest: async () => ({ status: HTTP_CREATED, text: '' }),
    });
    await new Promise((resolve) => setTimeout(resolve, UNTIL_CLOSED_OBSERVATION_MILLISECONDS));
    server.close();
    expect(elapsed).toBe(false);
  });

  it('reports elapsed when a listener reaches its timeout', async () => {
    let markElapsed: () => void = () => undefined;
    const elapsed = new Promise<void>((resolve) => {
      markElapsed = resolve;
    });
    const server = await nodeLoopbackListener()({
      lifetime: { kind: ListenerLifetime.TimesOut, timeoutMilliseconds: SHORT_MILLISECONDS },
      binding: { kind: PortBinding.AnyFree },
      onElapsed: markElapsed,
      onRequest: async () => ({ status: HTTP_CREATED, text: '' }),
    });
    await elapsed;
    server.close();
  });

  it('binds a free port when the binding is any free', async () => {
    const server = await nodeLoopbackListener()({
      lifetime: { kind: ListenerLifetime.UntilClosed },
      binding: { kind: PortBinding.AnyFree },
      onElapsed: () => undefined,
      onRequest: async () => ({ status: HTTP_CREATED, text: '' }),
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
      onElapsed: () => undefined,
      onRequest: async () => ({ status: HTTP_CREATED, text: '' }),
    });
    const fixedPort = probe.port;
    probe.close();
    const server = await nodeLoopbackListener()({
      lifetime: { kind: ListenerLifetime.UntilClosed },
      binding: { kind: PortBinding.Fixed, port: fixedPort },
      onElapsed: () => undefined,
      onRequest: async () => ({ status: HTTP_CREATED, text: 'fixed' }),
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
