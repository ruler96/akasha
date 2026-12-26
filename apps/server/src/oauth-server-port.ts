import { type OAuthProviderPort } from '@akasha/core';

export type OAuthServer = {
  oauth: OAuthProviderPort;
  serve: (request: Request) => Promise<Response>;
};
