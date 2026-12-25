import type { z } from 'zod';
import type { itemAnswerSchema, boxMoveSchema } from '../import-floor';
import type { PreparedItem } from './import-plan.types';

export type ItemAnswer = z.infer<typeof itemAnswerSchema>;

export type BoxMove = z.infer<typeof boxMoveSchema>;

export type Reroute = { index: number; prepared: PreparedItem; move: BoxMove };
