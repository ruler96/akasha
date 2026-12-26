import { z } from 'zod';
import { AgentRole } from './contract';

export enum OAuthErrorKind {
  ClientMetadataUnavailable = 'clientMetadataUnavailable',
  RequestRejected = 'requestRejected',
}

export class OAuthPortError extends Error {
  readonly kind: OAuthErrorKind;
  readonly redirectTo: string | null;

  constructor({ kind, description, redirectTo }: { kind: OAuthErrorKind; description: string; redirectTo: string | null }) {
    super(description);
    this.kind = kind;
    this.redirectTo = redirectTo;
  }
}

export type OAuthAuthRequest = {
  responseType: string;
  clientId: string;
  redirectUri: string;
  scope: string[];
  state: string;
  codeChallenge?: string;
  codeChallengeMethod?: string;
  resource?: string;
  issuer?: string;
};

type OAuthClient = { clientId: string; clientName?: string };

type OAuthConsent = {
  clientId: string;
  clientName: string;
  redirectHost: string;
  redirectIsLoopback: boolean;
};

export type OAuthGrant = { id: string; clientId: string; metadata: unknown; createdAt: number; redirectUri?: string };

type OAuthGrantPage = { items: OAuthGrant[]; cursor?: string };

const grantMetadataSchema = z.object({ role: z.enum(AgentRole) });

export function roleOfGrant({ grant }: { grant: OAuthGrant }): AgentRole {
  return grantMetadataSchema.parse(grant.metadata).role;
}

export function redirectHostOf({ redirectUri }: { redirectUri: string | undefined }): string | null {
  if (redirectUri === undefined) return null;
  return new URL(redirectUri).hostname;
}

export type OAuthProviderPort = {
  parseAuthRequest({ request }: { request: Request }): Promise<OAuthAuthRequest>;
  lookupClient({ clientId }: { clientId: string }): Promise<OAuthClient | null>;
  describeConsent({ authRequest }: { authRequest: OAuthAuthRequest }): Promise<OAuthConsent>;
  completeAuthorization({
    authRequest,
    userId,
    metadata,
    scope,
    props,
  }: {
    authRequest: OAuthAuthRequest;
    userId: string;
    metadata: Record<string, unknown>;
    scope: string[];
    props: unknown;
  }): Promise<{ redirectTo: string }>;
  listUserGrants({ userId, limit, cursor }: { userId: string; limit: number; cursor?: string }): Promise<OAuthGrantPage>;
  revokeGrant({ grantId, userId }: { grantId: string; userId: string }): Promise<void>;
};
