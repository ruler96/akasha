import { z } from 'zod';
import { propsSchema } from '../token-props';

export type TokenProps = z.infer<typeof propsSchema>;
