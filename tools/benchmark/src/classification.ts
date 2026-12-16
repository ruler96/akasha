import { z } from 'zod';
import { Domain, Sensitivity, type Classification } from '@akasha/core';

export type ClassificationResult = Classification & { id: string; injectionSuspected: boolean };

export const classificationSchema = z.object({
  id: z.string(),
  domains: z.array(z.enum(Domain)),
  sensitivity: z.enum(Sensitivity),
  summary: z.string(),
  people: z.array(z.object({ canonical: z.string(), mention: z.string() })),
  dates: z.array(z.object({ iso: z.iso.date(), what: z.string() })),
  commitments: z.array(z.object({ who: z.string(), what: z.string(), due: z.iso.date() })),
  facts: z.array(z.object({ subject: z.string(), predicate: z.string(), object: z.string(), validFrom: z.iso.date() })),
  injectionSuspected: z.boolean(),
});

export enum FailureReason {
  NoJsonArray = 'no_json_array',
  InvalidOutput = 'invalid_output',
  Missing = 'missing',
  EmptyResponse = 'empty_response',
}

export type OutputFailure = { id: string; reason: FailureReason; detail?: string };

export type BatchResult = { results: ClassificationResult[]; failures: OutputFailure[] };
