import { type Clock, type Random } from '@akasha/core';
import { type InviteRecord } from './directory.types';
import { type ServerPorts } from './server-ports.types';
import { type ServerStores } from './server-stores.types';

export type InviteContext = {
  request: Request;
  ports: ServerPorts;
  stores: ServerStores;
  invite: InviteRecord;
  clock: Clock;
  random: Random;
};
