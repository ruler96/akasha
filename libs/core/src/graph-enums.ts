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
