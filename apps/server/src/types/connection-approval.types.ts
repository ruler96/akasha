import { type Clock, type OAuthProviderPort, type Random } from '@akasha/core';
import { type ApprovalRecord } from './connection-selection.types';
import { type ServerPorts } from './server-ports.types';

export type ApprovalContext = {
  request: Request;
  ports: ServerPorts;
  oauth: OAuthProviderPort;
  approval: ApprovalRecord;
  clock: Clock;
  random: Random;
};
