export enum FactStatus {
  Proposed = 'proposed',
  Accepted = 'accepted',
  Rejected = 'rejected',
}

export enum ReviewOrigin {
  Owner = 'owner',
  Automatic = 'automatic',
}

export enum CommitmentStatus {
  Open = 'open',
  Done = 'done',
}

export enum EntityKind {
  Person = 'person',
  Company = 'company',
  Other = 'other',
}

export enum EntityRole {
  None = 'none',
  Owner = 'owner',
}

export enum EdgeConfidence {
  Explicit = 'explicit',
  Implied = 'implied',
}

export enum ValidFromOrigin {
  Stated = 'stated',
  SourceDate = 'source_date',
  Ingestion = 'ingestion',
}

export enum EvidenceKind {
  Excerpt = 'excerpt',
  Mention = 'mention',
  Date = 'date',
}

export enum SearchKind {
  Fact = 'fact',
  Commitment = 'commitment',
  Excerpt = 'excerpt',
  Date = 'date',
  Title = 'title',
}

export enum SearchStrategy {
  AllTerms = 'all_terms',
  PassageTerms = 'passage_terms',
  AnyTermPrefix = 'any_term_prefix',
}

export enum VectorLegStatus {
  Available = 'available',
  Unavailable = 'unavailable',
}

export enum TermMatch {
  All = 'AND',
  Any = 'OR',
}

export enum EnrichmentStatus {
  Pending = 'pending',
  Done = 'done',
}

export enum AuditedTable {
  Sources = 'sources',
  Facts = 'facts',
  EnrichmentQueue = 'enrichment_queue',
  Entities = 'entities',
  Boxes = 'boxes',
  Edges = 'edges',
  IdentityLinks = 'identity_links',
  Handoffs = 'handoffs',
  NotImported = 'not_imported',
}

export enum Divergence {
  DomainMismatch = 'domain_mismatch',
  HigherSensitivity = 'higher_sensitivity',
  VerifierUnavailable = 'verifier_unavailable',
  UnresolvedEndpoint = 'unresolved_endpoint',
}

export enum ReservationReason {
  Merged = 'merged',
}

export enum MergeOrigin {
  IdentityConfirmed = 'identity_confirmed',
  ExactFullName = 'exact_full_name',
  OwnerApproved = 'owner_approved',
}

export enum ReviewState {
  MergedAutomaticallyNotReviewed = 'merged_automatically_not_reviewed',
  ReviewedByOwner = 'reviewed_by_owner',
  NotApplicable = 'not_applicable',
}

export enum CandidateReason {
  SingleTokenName = 'single_token_name',
  AliasOnly = 'alias_only',
  Organization = 'organization',
  Ambiguous = 'ambiguous',
}

export enum CandidateStatus {
  Pending = 'pending',
  Approved = 'approved',
  Rejected = 'rejected',
}

export enum MovedTable {
  Entities = 'entities',
  EntityNames = 'entity_names',
  EntityAliases = 'entity_aliases',
  Evidence = 'evidence',
  Facts = 'facts',
  Commitments = 'commitments',
  Edges = 'edges',
  EdgeOrigins = 'edge_origins',
  EntityRedirects = 'entity_redirects',
}

export enum MoveAction {
  Repointed = 'repointed',
  Removed = 'removed',
  InsertedRow = 'inserted_row',
}
