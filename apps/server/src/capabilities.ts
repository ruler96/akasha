import type {
  AgentRole,
  BoxRecord,
  ChunkKind,
  ConnectionBoxSelection,
  ConnectionBoxState,
  OAuthGrant,
  RelationshipReview,
  Sensitivity,
} from '@akasha/core';
import type { GrantSelection, SelectionResult } from './connection-selection';

export enum PasskeyRevocation {
  Revoked = 'revoked',
  NotFound = 'not_found',
  LastPasskey = 'last_passkey',
}

export type Connection = {
  grantId: string;
  clientName: string | null;
  clientId: string;
  redirectHost: string | null;
  role: AgentRole;
  createdAt: string;
  boxes: { state: ConnectionBoxState; boxes: string[] };
};

export type ConnectionRecord = { grant: OAuthGrant; clientName: string | null };
export type GrantIdPage = { grantIds: string[]; nextCursor: string | undefined };

export type PasskeyListing = { credentialIdPrefix: string; createdAt: string; lastUsedAt: string | null };

export type AccountCapabilityPort = {
  connectionRecords: () => Promise<ConnectionRecord[]>;
  grantSelections: () => Promise<GrantSelection[]>;
  grantIds: () => Promise<string[]>;
  grantIdPage: ({ cursor }: { cursor: string | undefined }) => Promise<GrantIdPage>;
  revokeGrants: ({ grantIds }: { grantIds: string[] }) => Promise<void>;
  setUserLocale: ({ locale, timeZone }: { locale: string; timeZone: string }) => Promise<void>;
  setEdgeExtractionCeiling: ({ ceiling }: { ceiling: Sensitivity }) => Promise<void>;
  setRelationshipReview: ({ mode }: { mode: RelationshipReview }) => Promise<void>;
  setIgnoredChunkKinds: ({ ignoredKinds }: { ignoredKinds: ChunkKind[] }) => Promise<void>;
  listPasskeys: () => Promise<PasskeyListing[]>;
  passkeyCredentialIds: () => Promise<string[]>;
  deletePasskey: ({ credentialId }: { credentialId: string }) => Promise<boolean>;
};

export type ConnectionCapabilityPort = {
  selection: () => Promise<ConnectionBoxSelection | null>;
  select: ({
    selection,
    foundBoxes,
    role,
  }: {
    selection: ConnectionBoxSelection;
    foundBoxes: BoxRecord[];
    role: AgentRole;
  }) => Promise<SelectionResult>;
};
