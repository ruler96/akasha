import { createServer, connect } from 'node:net';
import { nodeEnvironmentOf } from '../src/adapters/node-adapters';

const READY_LINE = 'forwarder listening\n';

function requiredVariable({ name }: { name: string }): string {
  const value = nodeEnvironmentOf().valueOf({ name });
  if (value === null) throw new Error(`${name} is not set`);
  return value;
}

const listenPort = Number(requiredVariable({ name: 'FORWARD_LISTEN_PORT' }));
const targetHost = requiredVariable({ name: 'FORWARD_TARGET_HOST' });
const targetPort = Number(requiredVariable({ name: 'FORWARD_TARGET_PORT' }));

createServer((client) => {
  const upstream = connect(targetPort, targetHost);
  client.pipe(upstream).pipe(client);
  upstream.on('error', () => client.destroy());
  client.on('error', () => upstream.destroy());
}).listen(listenPort, '0.0.0.0', () => process.stdout.write(READY_LINE));
