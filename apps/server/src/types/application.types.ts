import { type Clock, type OAuthProviderPort, type Random, type RecordDigestPort, type TimingSafeComparer } from '@akasha/core';
import { type ServerPorts } from './server-ports.types';

export type OAuthRouteInput = { request: Request; oauth: OAuthProviderPort; props: unknown };

export type OAuthRoutes = {
  resource: (input: OAuthRouteInput) => Promise<Response>;
  media: (input: OAuthRouteInput) => Promise<Response>;
  defaultRoute: (input: { request: Request; oauth: OAuthProviderPort }) => Promise<Response>;
};

export type OAuthServerInput = {
  resource: string;
  origin: string;
  routes: OAuthRoutes;
  oversizedRegistrationDescriptionOf: (input: { clientMetadata: unknown }) => string | null;
};

export type OAuthServer = {
  oauth: OAuthProviderPort;
  serve: (request: Request) => Promise<Response>;
};

export type RouteContext = {
  ports: ServerPorts;
  clock: Clock;
  random: Random;
  timingSafeComparer: TimingSafeComparer;
  digest: RecordDigestPort;
};

export type ServeRequestInput = {
  request: Request;
  ports: ServerPorts;
  clock: Clock;
  random: Random;
  timingSafeComparer: TimingSafeComparer;
  digest: RecordDigestPort;
  oauthServerOf: (input: OAuthServerInput) => OAuthServer;
};
