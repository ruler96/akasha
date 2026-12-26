import {
  type AgentRole,
  type BoxRecord,
  type ChunkKind,
  type ConnectionBoxSelection,
  type ConnectionBoxState,
  type GrantSelection,
  type OAuthGrant,
  type RelationshipReview,
  type Sensitivity,
} from '@akasha/core';
import { type OAuthProviderPort } from '@akasha/core';

export type Connection = {
  grantId: string;
  clientName: string | null;
  clientId: string;
  redirectHost: string | null;
  role: AgentRole;
  createdAt: string;
  boxes: { state: ConnectionBoxState; boxes: string[] };
};

export type GrantConnection = Omit<Connection, 'clientName'>;

export type ConnectionSources = { grants: OAuthGrant[]; selections: GrantSelection[] };

export type ConnectionSourcesPage = ConnectionSources & { cursor: string | undefined };

export type GrantPage<Item> = { items: Item[]; cursor: string | undefined };

export type PasskeyListing = { credentialIdPrefix: string; createdAt: string; lastUsedAt: string | null };

export type AccountCapabilityPort = {
  connectionSourcesPage: ({ cursor }: { cursor: string | undefined }) => Promise<ConnectionSourcesPage>;
  lookupClient: OAuthProviderPort['lookupClient'];
  listGrantPage: ({ cursor }: { cursor: string | undefined }) => Promise<GrantPage<string>>;
  revokeGrant: ({ grantId }: { grantId: string }) => Promise<void>;
  deleteSelection: ({ grantId }: { grantId: string }) => Promise<void>;
  setUserLocale: ({ locale, timeZone }: { locale: string; timeZone: string }) => Promise<void>;
  setEdgeExtractionCeiling: ({ ceiling }: { ceiling: Sensitivity }) => Promise<void>;
  setRelationshipReview: ({ mode }: { mode: RelationshipReview }) => Promise<void>;
  setIgnoredChunkKinds: ({ ignoredKinds }: { ignoredKinds: ChunkKind[] }) => Promise<void>;
  listPasskeys: () => Promise<PasskeyListing[]>;
  listPasskeyCredentialIds: () => Promise<string[]>;
  deletePasskey: ({ credentialId, passkeyCount, at }: { credentialId: string; passkeyCount: number; at: string }) => Promise<boolean>;
};

export type ConnectionCapabilityPort = {
  selection: () => Promise<ConnectionBoxSelection | null>;
  save: ({ selection, at }: { selection: ConnectionBoxSelection; at: string }) => Promise<void>;
  requestApproval: ({
    id,
    selection,
    at,
    expiresAt,
  }: {
    id: string;
    selection: ConnectionBoxSelection;
    at: string;
    expiresAt: string;
  }) => Promise<string>;
};
