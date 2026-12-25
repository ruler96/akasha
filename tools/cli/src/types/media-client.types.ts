import type { z } from 'zod';
import type { multipartProgressSchema } from '../media-client';

export type MediaLimits = { singleMaxBytes: number; partBytes: number; requestBaseMilliseconds: number };

export type MultipartProgress = z.infer<typeof multipartProgressSchema>;

export type Checkpoint = (progress: MultipartProgress | null) => Promise<void>;
