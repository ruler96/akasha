import type { z } from 'zod';
import type { goldSchema, questionSchema } from '../questions';

export type Question = z.infer<typeof questionSchema>;
export type GoldEntry = z.infer<typeof goldSchema>;
