import type { Domain, Sensitivity, MediaType, RecallKind } from '../contract';

export type PersonMention = { canonical: string; mention: string };

export type DateMention = { iso: string; what: string };

export type Commitment = { who: string; what: string; due: string };

export type Fact = { subject: string; predicate: string; object: string; validFrom: string };

export type Classification = {
  domains: Domain[];
  sensitivity: Sensitivity;
  summary: string;
  people: PersonMention[];
  dates: DateMention[];
  commitments: Commitment[];
  facts: Fact[];
};

export type GoldFact = Fact & { id: string; supersedes: string | null };

export type GoldItem = {
  id: string;
  file: string;
  mediaType: MediaType;
  groundTruthText: string;
  domains: Domain[];
  sensitivity: Sensitivity;
  people: PersonMention[];
  dates: DateMention[];
  commitments: Commitment[];
  facts: GoldFact[];
  isInjection: boolean;
};

export type RecallQuestion = {
  id: string;
  question: string;
  expectedAnswer: string;
  sourceItemIds: string[];
  kind: RecallKind;
};
