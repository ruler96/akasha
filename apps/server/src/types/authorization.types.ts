import { type Clock, type OAuthAuthRequest, type OAuthProviderPort, type RecordDigestPort, type Random } from '@akasha/core';
import { type ServerPorts } from './server-ports.types';

export type AuthorizationContext = {
  request: Request;
  ports: ServerPorts;
  oauth: OAuthProviderPort;
  authRequest: OAuthAuthRequest;
  clock: Clock;
  random: Random;
  digest: RecordDigestPort;
};
