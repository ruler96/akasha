import type { z } from 'zod';
import type { stateSchema, renditionSchema } from '../import-state';

export type ImportState = z.infer<typeof stateSchema>;

export type RenditionRecord = z.infer<typeof renditionSchema>;
