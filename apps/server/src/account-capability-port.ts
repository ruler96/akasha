import { type ChunkKind, type RelationshipReview, type Sensitivity } from '@akasha/core';
import { type OAuthProviderPort } from '@akasha/core';
import { type ConnectionSourcesPage, type GrantPage, type PasskeyListing } from './types/capabilities.types';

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
  deletePasskey: ({ credentialId, passkeyCount }: { credentialId: string; passkeyCount: number }) => Promise<boolean>;
};
