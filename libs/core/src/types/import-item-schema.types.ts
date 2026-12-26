import type { z } from 'zod';
import type { importItemSchema } from '../import-item-schema';

export type ImportItem = z.infer<typeof importItemSchema>;
