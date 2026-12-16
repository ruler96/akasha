import { findOwner } from './directory';
import type { BrainGrant, BrainStore } from './brain-store';
import { propsSchema } from './token-props';

export type OpenBrain = { brain: DurableObjectStub<BrainStore>; grant: BrainGrant };

// NB ADR 0004: this is the only module that turns an owner id into a Durable Object stub; the id comes only from verified token props and the owner is re-checked in the directory on every call.
export async function openBrain({ env, props }: { env: Cloudflare.Env; props: unknown }): Promise<OpenBrain | null> {
  const parsed = propsSchema.safeParse(props);
  if (!parsed.success) return null;
  const { ownerId, role, clientId } = parsed.data;
  const owner = await findOwner({ directory: env.DIRECTORY, ownerId });
  if (owner === null) return null;
  if (owner.suspendedAt !== null) return null;
  return { brain: env.BRAIN.get(env.BRAIN.idFromName(ownerId)), grant: { role, clientId } };
}
