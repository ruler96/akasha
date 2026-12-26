import { RelationshipReview, LocaleSource, type Sensitivity } from '@akasha/core';

export type OwnerRow = {
  id: string;
  display_name: string;
  suspended_at: string | null;
  sessions_valid_after: string | null;
  locale: string;
  locale_source: LocaleSource;
  time_zone: string;
  time_zone_source: LocaleSource;
  edge_ceiling: Sensitivity;
  relationship_review: RelationshipReview;
  ignored_chunk_kinds: string;
};

export type PasskeyRow = {
  credential_id: string;
  owner_id: string;
  public_key: ArrayBuffer | number[];
  counter: number;
  transports: string;
  suspended_at: string | null;
};

export type PasskeySummaryRow = { credential_id: string; created_at: string; last_used_at: string | null };

export type InviteRow = { token_hash: string; label: string; owner_id: string | null };
