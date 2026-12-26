import type { z } from 'zod';
import type { traceEntrySchema } from '../trace-log';

export type TraceEntry = z.infer<typeof traceEntrySchema>;
