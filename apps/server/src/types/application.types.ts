import { type Clock, type OAuthProviderPort, type Random, type TimingSafeComparer } from '@akasha/core';
import { type RegistrationRejectionOf } from './registration.types';
import { type ServerPorts } from './server-ports.types';

export type OAuthRouteInput = { request: Request; oauth: OAuthProviderPort; props: unknown };

export type OAuthRoutes = {
  resource: (input: OAuthRouteInput) => Promise<Response>;
  media: (input: OAuthRouteInput) => Promise<Response>;
  defaultRoute: (input: { request: Request; oauth: OAuthProviderPort }) => Promise<Response>;
};

export type OAuthServerInput = { resource: string; origin: string; routes: OAuthRoutes; registrationRejectionOf: RegistrationRejectionOf };

export type OAuthServer = {
  oauth: OAuthProviderPort;
  serve: (request: Request, executionContext: ExecutionContext) => Promise<Response>;
};

export type RouteContext = { ports: ServerPorts; clock: Clock; random: Random; timingSafeComparer: TimingSafeComparer };
