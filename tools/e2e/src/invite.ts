import { nodeProcessSpawnerOf } from '@akasha/process-adapters';
import {
  INVITE_LABEL_FLAG,
  INVITE_ROUTE_PREFIX,
  OWNER_FLAG,
  INVITE_SCRIPT,
  PACKAGE_RUNNER,
  PERSIST_TO_FLAG,
  SERVER_ORIGIN,
  SERVER_PACKAGE,
} from './constants';
import { wranglerEnvironment } from './server';

const processSpawner = nodeProcessSpawnerOf();

export async function createInvite({ directory, label, ownerId }: { directory: string; label: string; ownerId?: string }): Promise<string> {
  const ownerArguments = ownerId === undefined ? [] : [OWNER_FLAG, ownerId];
  const { stdout: output } = processSpawner.executeSync({
    program: PACKAGE_RUNNER,
    args: [
      '--silent',
      '--filter',
      SERVER_PACKAGE,
      INVITE_SCRIPT,
      '--',
      INVITE_LABEL_FLAG,
      label,
      ...ownerArguments,
      PERSIST_TO_FLAG,
      directory,
    ],
    env: wranglerEnvironment({ directory }),
  });
  const link = output.trim().split('\n').at(-1);
  if (link === undefined || !link.includes(INVITE_ROUTE_PREFIX)) throw new Error('The invite script printed no invite link');
  return `${SERVER_ORIGIN}${INVITE_ROUTE_PREFIX}${link.slice(link.indexOf(INVITE_ROUTE_PREFIX) + INVITE_ROUTE_PREFIX.length)}`;
}
