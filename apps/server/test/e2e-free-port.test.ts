import { createServer, type Server } from 'node:http';
import { describe, expect, it } from 'vitest';
import { freePortFinderOf } from '@akasha/free-port';

const PORT_COUNT = 2;

function listenOn({ port }: { port: number }): Promise<Server> {
  const server = createServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

describe('the e2e free ports', () => {
  it('picks distinct ports that nothing listens on, so two runs at once do not share one', async () => {
    const ports = await freePortFinderOf().freePorts({ count: PORT_COUNT });
    expect(new Set(ports).size).toBe(PORT_COUNT);
    const held = await Promise.all(ports.map((port) => listenOn({ port })));
    await Promise.all(held.map((server) => new Promise((done) => server.close(done))));
  });
});
