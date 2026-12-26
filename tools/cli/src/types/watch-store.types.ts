import type { z } from 'zod';
import type { watchStoreSchema } from '../watch-store';

export type WatchState = z.infer<typeof watchStoreSchema>;
