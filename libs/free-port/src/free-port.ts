import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const LOOPBACK_HOST = '127.0.0.1';
const ANY_FREE_PORT = 0;

function listenOn(): Promise<Server> {
  const server = createServer();
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(ANY_FREE_PORT, LOOPBACK_HOST, () => resolve(server));
  });
}

function closed(server: Server): Promise<void> {
  return new Promise((done, fail) => server.close((error) => (error ? fail(error) : done())));
}

export async function freePortsOf({ count }: { count: number }): Promise<number[]> {
  const servers = await Promise.all(Array.from({ length: count }, () => listenOn()));
  const ports = servers.map((server) => (server.address() as AddressInfo).port);
  await Promise.all(servers.map((server) => closed(server)));
  return ports;
}
