
export type RecentFact = { subject: string; predicate: string; object: string; validFrom: string };

export type BoxCount = { slug: string; domain: string; sensitivity: string; sources: number; facts: number; entities: number };

export type ProposedCounts = { facts: number; relationships: number; automaticRelationships: number };
