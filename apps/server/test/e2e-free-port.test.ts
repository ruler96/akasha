import { HTTP_OK_STATUS_CODE, ListenerLifetime, PortBinding } from '@akasha/core';
import { freePortFinderOf } from '@akasha/free-port';
import { nodeLoopbackListener } from '@akasha/loopback-listener-adapters';
import { describe, expect, it } from 'vitest';

const PORT_COUNT = 2;

describe('the e2e free ports', () => {
  it('picks distinct ports that nothing listens on, so two runs at once do not share one', async () => {
    const ports = await freePortFinderOf().freePorts({ count: PORT_COUNT });
    expect(new Set(ports).size).toBe(PORT_COUNT);
    const held = await Promise.all(
      ports.map((port) =>
        nodeLoopbackListener()({
          lifetime: { kind: ListenerLifetime.UntilClosed },
          binding: { kind: PortBinding.Fixed, port },
          onRequest: async () => ({ status: HTTP_OK_STATUS_CODE, text: '' }),
        }),
      ),
    );
    held.forEach((server) => server.close());
  });
});
