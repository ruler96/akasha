import { z } from 'zod';
import {
  CLASSIFICATION_LIST_MAX_COUNT,
  EXTERNAL_REFERENCE_MAX_LENGTH,
  IMPORT_MEDIA_MAX_COUNT,
  LABEL_MAX_LENGTH,
  MEDIA_SHA256_PATTERN,
  MODEL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  STATEMENT_MAX_LENGTH,
  TEXT_MAX_LENGTH,
  TITLE_MAX_LENGTH,
  URL_MAX_LENGTH,
} from './constants';
import { MediaType, RelationKind } from './contract';
import { CommitmentStatus, FactStatus } from './graph-enums';
import { boxSlugSchema } from './path-schemas';

const nameSchema = z.string().min(1).max(NAME_MAX_LENGTH);
const statementSchema = z.string().min(1).max(STATEMENT_MAX_LENGTH);
const reviewedStatusSchema = z.enum(FactStatus);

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

export const importItemSchema = z.object({
  externalReference: z.string().min(1).max(EXTERNAL_REFERENCE_MAX_LENGTH),
  originalDate: z.iso.date(),
  box: boxSlugSchema,
  sourceType: z.enum(MediaType),
  title: z.string().min(1).max(TITLE_MAX_LENGTH),
  text: z.string().min(1).max(TEXT_MAX_LENGTH),
  model: z.string().min(1).max(MODEL_MAX_LENGTH),
  url: z.url().max(URL_MAX_LENGTH).optional(),
  verify: z.boolean().optional(),
  people: z.array(personSchema).max(CLASSIFICATION_LIST_MAX_COUNT).default([]),
  facts: z
    .array(factSchema.extend({ validTo: z.iso.date().optional(), status: reviewedStatusSchema.optional() }))
    .max(CLASSIFICATION_LIST_MAX_COUNT)
    .default([]),
  dates: z.array(dateSchema).max(CLASSIFICATION_LIST_MAX_COUNT).default([]),
  commitments: z
    .array(commitmentSchema.extend({ status: z.enum(CommitmentStatus).optional() }))
    .max(CLASSIFICATION_LIST_MAX_COUNT)
    .default([]),
  relationships: z
    .array(relationshipSchema.extend({ status: reviewedStatusSchema.optional() }))
    .max(CLASSIFICATION_LIST_MAX_COUNT)
    .default([]),
  media: z
    .array(z.string().regex(MEDIA_SHA256_PATTERN))
    .max(IMPORT_MEDIA_MAX_COUNT)
    .default([])
    .transform((hashes) => [...new Set(hashes)]),
});

export type ImportItem = z.infer<typeof importItemSchema>;
