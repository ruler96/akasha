import type { TcpForwarder } from '@akasha/core';
import { connect, createServer, type Socket } from 'node:net';
import { ALL_INTERFACES_HOST } from '../constants';

export function nodeTcpForwarder(): TcpForwarder {
  return async ({ listenPort, targetHost, targetPort }) => {
    const sockets = new Set<Socket>();
    const server = createServer((client) => {
      const upstream = connect(targetPort, targetHost);
      sockets.add(client);
      sockets.add(upstream);
      client.pipe(upstream).pipe(client);
      upstream.on('error', () => client.destroy());
      client.on('error', () => upstream.destroy());
    });
    await new Promise<void>((resolve) => server.listen(listenPort, ALL_INTERFACES_HOST, resolve));
    return {
      close() {
        server.close();
        sockets.forEach((socket) => socket.destroy());
      },
    };
  };
}
