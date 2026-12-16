import { AgentRole } from '@akasha/core';
import { z } from 'zod';

export const propsSchema = z.object({
  ownerId: z.uuid(),
  role: z.enum(AgentRole),
  clientId: z.string().min(1),
});

export type TokenProps = z.infer<typeof propsSchema>;
