import type { IssuedTokens } from './oauth-client-port';

export type SessionTransport = {
  refreshTokens({ origin, clientId, refreshToken }: { origin: string; clientId: string; refreshToken: string }): Promise<IssuedTokens>;
};

export type AuthorizedSession = {
  url: string;
  token: string;
  freshAccessToken: () => Promise<string>;
  renewedAccessToken: () => Promise<string>;
};

export class RequestTimedOutError extends Error {
  constructor({ cause }: { cause: unknown }) {
    super('Request timed out', { cause });
  }
}

export class NotSignedInError extends Error {}

export class SessionEndedError extends Error {
  constructor({ cause }: { cause: unknown }) {
    super('Session ended', { cause });
  }
}

export class SessionLostResponseError extends Error {
  constructor({ cause }: { cause: unknown }) {
    super('Session may have been rotated by a lost response', { cause });
  }
}
