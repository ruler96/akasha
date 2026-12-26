import { Divergence, type CommitmentStatus, type EntityTarget, type FactStatus, type WriteOperation } from '@akasha/core';
import { type IntakeClassification } from './schemas.types';

export type ClassificationOutcome = { operations: WriteOperation[]; divergences: Divergence[] };

export type Relationship = NonNullable<IntakeClassification['relationships']>[number] & { status?: FactStatus };

export type ReviewedClassification = Omit<IntakeClassification, 'facts' | 'commitments' | 'relationships'> & {
  facts: (IntakeClassification['facts'][number] & { validTo?: string; status?: FactStatus })[];
  commitments: (IntakeClassification['commitments'][number] & { status?: CommitmentStatus })[];
  relationships?: Relationship[];
};

export type EndpointOutcome = { target: EntityTarget; operations: WriteOperation[] };
