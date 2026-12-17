import {
  boxSlugSchema,
  CommitmentStatus,
  EXTERNAL_REFERENCE_MAX_LENGTH,
  FactStatus,
  IMPORT_MEDIA_MAX_COUNT,
  MEDIA_SHA256_PATTERN,
  MediaType,
} from '@akasha/core';
import { z } from 'zod';
import { CLASSIFICATION_LIST_MAX_COUNT, MODEL_MAX_LENGTH, TEXT_MAX_LENGTH, TITLE_MAX_LENGTH, URL_MAX_LENGTH } from './constants';
import { commitmentSchema, dateSchema, factSchema, isoDateSchema, personSchema, relationshipSchema } from './schemas';

const reviewedStatusSchema = z.enum(FactStatus);
const listMax = CLASSIFICATION_LIST_MAX_COUNT;

export const importItemSchema = z.object({
  externalReference: z.string().min(1).max(EXTERNAL_REFERENCE_MAX_LENGTH),
  originalDate: isoDateSchema,
  box: boxSlugSchema,
  sourceType: z.enum(MediaType),
  title: z.string().min(1).max(TITLE_MAX_LENGTH),
  text: z.string().min(1).max(TEXT_MAX_LENGTH),
  model: z.string().min(1).max(MODEL_MAX_LENGTH),
  url: z.url().max(URL_MAX_LENGTH).optional(),
  verify: z.boolean().optional(),
  people: z.array(personSchema).max(listMax).default([]),
  facts: z
    .array(factSchema.extend({ validTo: isoDateSchema.optional(), status: reviewedStatusSchema.optional() }))
    .max(listMax)
    .default([]),
  dates: z.array(dateSchema).max(listMax).default([]),
  commitments: z
    .array(commitmentSchema.extend({ status: z.enum(CommitmentStatus).optional() }))
    .max(listMax)
    .default([]),
  relationships: z
    .array(relationshipSchema.extend({ status: reviewedStatusSchema.optional() }))
    .max(listMax)
    .default([]),
  media: z
    .array(z.string().regex(MEDIA_SHA256_PATTERN))
    .max(IMPORT_MEDIA_MAX_COUNT)
    .default([])
    .transform((hashes) => [...new Set(hashes)]),
});

export type ImportItem = z.infer<typeof importItemSchema>;
