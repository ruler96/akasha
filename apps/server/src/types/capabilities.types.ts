import {
  type AgentRole,
  type BoxRecord,
  type ChunkKind,
  type ConnectionBoxSelection,
  type ConnectionBoxState,
  type RelationshipReview,
  type Sensitivity,
} from '@akasha/core';
import { type OAuthProviderPort } from '@akasha/core';
import { type SelectionResult } from './connection-selection.types';
import { PasskeyRevocation } from '../capabilities';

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

export type PasskeyListing = { credentialIdPrefix: string; createdAt: string; lastUsedAt: string | null };

export type AccountCapabilityPort = {
  listConnections: () => Promise<GrantConnection[]>;
  lookupClient: OAuthProviderPort['lookupClient'];
  revokeConnection: ({ grantId }: { grantId: string }) => Promise<boolean>;
  setUserLocale: ({ locale, timeZone }: { locale: string; timeZone: string }) => Promise<void>;
  setEdgeExtractionCeiling: ({ ceiling }: { ceiling: Sensitivity }) => Promise<void>;
  setRelationshipReview: ({ mode }: { mode: RelationshipReview }) => Promise<void>;
  setIgnoredChunkKinds: ({ ignoredKinds }: { ignoredKinds: ChunkKind[] }) => Promise<void>;
  listPasskeys: () => Promise<PasskeyListing[]>;
  revokePasskey: ({ credentialIdPrefix }: { credentialIdPrefix: string }) => Promise<PasskeyRevocation>;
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
