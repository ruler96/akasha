export enum FactStatus {
  Proposed = 'proposed',
  Accepted = 'accepted',
  Rejected = 'rejected',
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
}

export enum Divergence {
  DomainMismatch = 'domain_mismatch',
  HigherSensitivity = 'higher_sensitivity',
  VerifierUnavailable = 'verifier_unavailable',
}
