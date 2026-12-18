import { commitmentSchema, dateSchema, factSchema, personSchema, relationshipSchema, TERMS_MAX_COUNT } from '@akasha/core';
import { z } from 'zod';
import { CLASSIFICATION_LIST_MAX_COUNT, IDENTIFIER_MAX_LENGTH, QUERY_MAX_LENGTH, TERM_MAX_LENGTH } from './constants';

export const identifierSchema = z.string().min(1).max(IDENTIFIER_MAX_LENGTH);

export const readingQuerySchema = z.union([
  z.string().min(1).max(QUERY_MAX_LENGTH),
  z.array(z.string().max(TERM_MAX_LENGTH)).min(1).max(TERMS_MAX_COUNT),
]);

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
