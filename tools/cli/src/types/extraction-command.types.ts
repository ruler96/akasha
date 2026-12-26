import type { z } from 'zod';
import type { extractionAnswerSchema } from '../extraction-command';

export type ExtractionReport = z.infer<typeof extractionAnswerSchema>;
