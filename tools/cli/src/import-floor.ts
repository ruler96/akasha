import { ImportOutcome } from '@akasha/core';
import { z } from 'zod';
import type { PreparedItem } from './import-plan';

export enum FloorPolicy {
  Suggested = 'suggested',
  Fail = 'fail',
}

export const refusedMediaSchema = z.object({ sha256: z.string(), reason: z.string() });

export const itemAnswerSchema = z.object({
  index: z.number(),
  externalReference: z.string().nullable(),
  outcome: z.enum(ImportOutcome),
  reason: z.string().nullable(),
  suggestedBox: z.string().nullable(),
  refusedMedia: z.array(refusedMediaSchema),
});

export type ItemAnswer = z.infer<typeof itemAnswerSchema>;

export const boxMoveSchema = z.object({ externalReference: z.string(), from: z.string(), to: z.string() });

export type BoxMove = z.infer<typeof boxMoveSchema>;

export type Reroute = { index: number; prepared: PreparedItem; move: BoxMove };

export function reroutesOf({ batch, answers }: { batch: PreparedItem[]; answers: ItemAnswer[] }): Reroute[] {
  return answers.flatMap(({ index, outcome, suggestedBox }) => {
    const prepared = batch[index];
    if (prepared === undefined || outcome !== ImportOutcome.Error || suggestedBox === null) return [];
    const from = prepared.item.box;
    if (typeof from !== 'string') return [];
    const move = { externalReference: prepared.externalReference, from, to: suggestedBox };
    return [{ index, prepared: { ...prepared, item: { ...prepared.item, box: suggestedBox } }, move }];
  });
}
