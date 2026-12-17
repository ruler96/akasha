import { z } from 'zod';
import { CLASSIFICATION_LIST_MAX_COUNT, IDENTIFIER_MAX_LENGTH, NAME_MAX_LENGTH, STATEMENT_MAX_LENGTH } from './constants';

const nameSchema = z.string().min(1).max(NAME_MAX_LENGTH);
const statementSchema = z.string().min(1).max(STATEMENT_MAX_LENGTH);

export const identifierSchema = z.string().min(1).max(IDENTIFIER_MAX_LENGTH);

export const classificationSchema = z.object({
  facts: z
    .array(
      z.object({
        subject: nameSchema,
        predicate: statementSchema,
        object: statementSchema,
        validFrom: z.iso.date(),
        confidence: z.number().min(0).max(1),
      }),
    )
    .max(CLASSIFICATION_LIST_MAX_COUNT),
});

export const intakeClassificationSchema = classificationSchema.extend({
  people: z.array(z.object({ canonical: nameSchema, mention: nameSchema })).max(CLASSIFICATION_LIST_MAX_COUNT),
  dates: z.array(z.object({ iso: z.iso.date(), what: statementSchema })).max(CLASSIFICATION_LIST_MAX_COUNT),
  commitments: z.array(z.object({ who: nameSchema, what: statementSchema, due: z.iso.date() })).max(CLASSIFICATION_LIST_MAX_COUNT),
});

export type IntakeClassification = z.infer<typeof intakeClassificationSchema>;
