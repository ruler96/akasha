import { createServer, connect } from 'node:net';
import { describe, expect, it } from 'vitest';
import { nodeTcpForwarder } from './tcp-forwarder-adapter';

const ANY_FREE_PORT = 0;
const LOOPBACK_ADDRESS = '127.0.0.1';
const PROBE = 'probe';

function freePortOf(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.listen(ANY_FREE_PORT, LOOPBACK_ADDRESS, () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === 'object' && address !== null ? address.port : 0));
    });
  });
}

describe('node tcp forwarder', () => {
  it('passes bytes to the target and the answer back', async () => {
    const target = createServer((socket) => socket.on('data', (chunk) => socket.write(`echo:${chunk.toString()}`)));
    await new Promise<void>((resolve) => target.listen(ANY_FREE_PORT, LOOPBACK_ADDRESS, resolve));
    const targetAddress = target.address();
    const targetPort = typeof targetAddress === 'object' && targetAddress !== null ? targetAddress.port : 0;
    const listenPort = await freePortOf();
    const forwarder = await nodeTcpForwarder()({ listenPort, targetHost: LOOPBACK_ADDRESS, targetPort });
    try {
      const answer = await new Promise<string>((resolve) => {
        const client = connect(listenPort, LOOPBACK_ADDRESS, () => client.write(PROBE));
        client.on('data', (chunk) => {
          resolve(chunk.toString());
          client.destroy();
        });
      });
      expect(answer).toBe(`echo:${PROBE}`);
    } finally {
      forwarder.close();
      target.close();
    }
  });

  it('closes the client when the target is unreachable', async () => {
    const unreachablePort = await freePortOf();
    const listenPort = await freePortOf();
    const forwarder = await nodeTcpForwarder()({ listenPort, targetHost: LOOPBACK_ADDRESS, targetPort: unreachablePort });
    try {
      const closed = await new Promise<boolean>((resolve) => {
        const client = connect(listenPort, LOOPBACK_ADDRESS);
        client.on('close', () => resolve(true));
        client.on('error', () => undefined);
      });
      expect(closed).toBe(true);
    } finally {
      forwarder.close();
    }
  });
});
