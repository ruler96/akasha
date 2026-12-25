import type { OAuthProviderPort } from '@akasha/core';

export type OAuthRouteInput = { request: Request; oauth: OAuthProviderPort; props: unknown };
export type OAuthRoutes = {
  resource: (input: OAuthRouteInput) => Promise<Response>;
  media: (input: OAuthRouteInput) => Promise<Response>;
  defaultRoute: (input: { request: Request; oauth: OAuthProviderPort }) => Promise<Response>;
};
export type OAuthServerInput = { resource: string; origin: string; routes: OAuthRoutes };
export type OAuthServer = {
  oauth: OAuthProviderPort;
  serve: (request: Request, executionContext: ExecutionContext) => Promise<Response>;
};
