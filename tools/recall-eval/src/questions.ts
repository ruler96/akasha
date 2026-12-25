import { z } from 'zod';

export const questionSchema = z.looseObject({
  id: z.string(),
  category: z.string(),
  question: z.string(),
  restricted: z.boolean(),
  sources: z.array(z.looseObject({ repo: z.string(), path: z.string() })),
});

export const goldSchema = z.object({ id: z.string(), goldSourceIds: z.array(z.string()), unmapped: z.array(z.string()) });
