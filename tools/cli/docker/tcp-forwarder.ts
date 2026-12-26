import { nodeTcpForwarder } from '@akasha/loopback-listener-adapters/adapters/tcp-forwarder-adapter';
import { nodeEnvironmentOf } from '../src/adapters/node-adapters';

const READY_LINE = 'forwarder listening\n';

function requiredVariable({ name }: { name: string }): string {
  const value = nodeEnvironmentOf().valueOf({ name });
  if (value === null) throw new Error(`${name} is not set`);
  return value;
}

void nodeTcpForwarder()({
  listenPort: Number(requiredVariable({ name: 'FORWARD_LISTEN_PORT' })),
  targetHost: requiredVariable({ name: 'FORWARD_TARGET_HOST' }),
  targetPort: Number(requiredVariable({ name: 'FORWARD_TARGET_PORT' })),
}).then(() => process.stdout.write(READY_LINE));
