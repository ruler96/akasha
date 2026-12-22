import { execFileSync } from 'node:child_process';
import {
  INVITE_LABEL_FLAG,
  INVITE_ROUTE_PREFIX,
  INVITE_SCRIPT,
  PACKAGE_RUNNER,
  PERSIST_TO_FLAG,
  SERVER_ORIGIN,
  SERVER_PACKAGE,
} from './constants';
import { wranglerEnvironment } from './server';

export async function createInvite({ directory, label }: { directory: string; label: string }): Promise<string> {
  const output = execFileSync(
    PACKAGE_RUNNER,
    ['--silent', '--filter', SERVER_PACKAGE, INVITE_SCRIPT, '--', INVITE_LABEL_FLAG, label, PERSIST_TO_FLAG, directory],
    {
      encoding: 'utf8',
      env: wranglerEnvironment({ directory }),
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  const link = output.trim().split('\n').at(-1);
  if (link === undefined || !link.includes(INVITE_ROUTE_PREFIX)) throw new Error('The invite script printed no invite link');
  return `${SERVER_ORIGIN}${INVITE_ROUTE_PREFIX}${link.slice(link.indexOf(INVITE_ROUTE_PREFIX) + INVITE_ROUTE_PREFIX.length)}`;
}
