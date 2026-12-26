export type StoredFactRow = { status: string; origin: string; source: string; domain: string; sensitivity: string };

export type FactObjectRow = { status: string; object: string };

export type FactValidityRow = { validTo: string | null; supersededBy: number | null };

export type BrainFactPort = {
  factsWithPredicate({ predicate }: { predicate: string }): Promise<StoredFactRow[]>;
  factIdsWithPredicate({ predicate }: { predicate: string }): Promise<number[]>;
  factObjectOf({ factId }: { factId: number }): Promise<FactObjectRow | null>;
  factValidityOf({ factId }: { factId: number }): Promise<FactValidityRow | null>;
  factStatuses({ predicate, subjectEntityId }: { predicate: string; subjectEntityId: number }): Promise<string[]>;
  countFacts({ predicate }: { predicate: string }): Promise<number>;
  countCommitmentsOfSource({ sourceId }: { sourceId: string }): Promise<number>;
};
