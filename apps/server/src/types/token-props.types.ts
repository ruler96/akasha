import type { z } from 'zod';
import type { propsSchema } from '../token-props';

export type TokenProps = z.infer<typeof propsSchema>;
