import type { z } from 'zod';
import type { watchStoreSchema } from '../watch-store';

export type WatchStore = z.infer<typeof watchStoreSchema>;
