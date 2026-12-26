import type { z } from 'zod';
import type { sourcePageSchema } from '../tool-results';

export type SourcePage = z.infer<typeof sourcePageSchema>;
