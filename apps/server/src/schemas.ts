import { boxSlugSchema, RelationKind } from '@akasha/core';
import { z } from 'zod';
import {
  CLASSIFICATION_LIST_MAX_COUNT,
  IDENTIFIER_MAX_LENGTH,
  LABEL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  QUERY_MAX_LENGTH,
  STATEMENT_MAX_LENGTH,
  TERM_MAX_LENGTH,
  TERMS_MAX_COUNT,
} from './constants';

const nameSchema = z.string().min(1).max(NAME_MAX_LENGTH);
const statementSchema = z.string().min(1).max(STATEMENT_MAX_LENGTH);

export const identifierSchema = z.string().min(1).max(IDENTIFIER_MAX_LENGTH);

export const readingQuerySchema = z.union([
  z.string().min(1).max(QUERY_MAX_LENGTH),
  z.array(z.string().max(TERM_MAX_LENGTH)).min(1).max(TERMS_MAX_COUNT),
]);

export const factSchema = z.object({
  subject: nameSchema,
  predicate: statementSchema,
  object: statementSchema,
  validFrom: z.iso.date(),
  confidence: z.number().min(0).max(1),
});

export const personSchema = z.object({ canonical: nameSchema, mention: nameSchema });
export const dateSchema = z.object({ iso: z.iso.date(), what: statementSchema });
export const commitmentSchema = z.object({ who: nameSchema, what: statementSchema, due: z.iso.date() });

export const relationshipSchema = z.object({
  from: nameSchema,
  relation: z.enum(RelationKind),
  to: nameSchema,
  label: z.string().min(1).max(LABEL_MAX_LENGTH).optional(),
  validFrom: z.iso.date(),
  validTo: z.iso.date().optional(),
  confidence: z.number().min(0).max(1),
  evidence: statementSchema,
});

export const classificationSchema = z.object({
  facts: z.array(factSchema).max(CLASSIFICATION_LIST_MAX_COUNT),
  relationships: z.array(relationshipSchema).max(CLASSIFICATION_LIST_MAX_COUNT).optional(),
});

export const intakeClassificationSchema = classificationSchema.extend({
  people: z.array(personSchema).max(CLASSIFICATION_LIST_MAX_COUNT),
  dates: z.array(dateSchema).max(CLASSIFICATION_LIST_MAX_COUNT),
  commitments: z.array(commitmentSchema).max(CLASSIFICATION_LIST_MAX_COUNT),
});

export type IntakeClassification = z.infer<typeof intakeClassificationSchema>;
