import { AgentRole } from '@akasha/core';
import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { AccountCapability } from './account-capability';
import { findOwner } from './directory';
import type { BrainGrant, BrainStore } from './brain-store';
import { propsSchema } from './token-props';

export type OpenBrain = {
  brain: DurableObjectStub<BrainStore>;
  grant: BrainGrant;
  ownerId: string;
  account: AccountCapability | null;
};

// NB ADR 0004: this is the only module that turns an owner id into a Durable Object stub; the id comes only from verified token props and the owner is re-checked in the directory on every call.
// NB ADR 0007: the only authority the brain receives over the directory and the grants is an account capability fixed to this owner, and only for the owner role.
export async function openBrain({
  env,
  props,
  helpers,
}: {
  env: Cloudflare.Env;
  props: unknown;
  helpers: OAuthHelpers;
}): Promise<OpenBrain | null> {
  const parsed = propsSchema.safeParse(props);
  if (!parsed.success) return null;
  const { ownerId, role, clientId, signedInAt } = parsed.data;
  const owner = await findOwner({ directory: env.DIRECTORY, ownerId });
  if (owner === null) return null;
  if (owner.suspendedAt !== null) return null;
  const isSignedInBeforeCutOff = owner.sessionsValidAfter !== null && signedInAt <= owner.sessionsValidAfter;
  if (isSignedInBeforeCutOff) return null;
  const account = role === AgentRole.Owner ? new AccountCapability({ ownerId, directory: env.DIRECTORY, helpers }) : null;
  return { brain: env.BRAIN.get(env.BRAIN.idFromName(ownerId)), grant: { role, clientId, allowedBoxes: null }, ownerId, account };
}
