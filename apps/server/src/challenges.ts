import type { Clock } from '@akasha/core';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { z } from 'zod';
import { CHALLENGE_TTL_SECONDS, MILLISECONDS_PER_SECOND } from './constants';
import { ChallengeKind } from './enums';

const challengeRowSchema = z.object({
  kind: z.enum(ChallengeKind),
  binding: z.string().min(1),
  owner_id: z.uuid().nullable(),
  display_name: z.string().nullable(),
});

const clientDataSchema = z.object({ challenge: z.string().min(1) });

export type ChallengeRecord = { kind: ChallengeKind; binding: string; ownerId: string | null; displayName: string | null };

export type ChallengeInsert = { challenge: string; details: ChallengeRecord; now: string; expiresAt: string };

export type ChallengeConsume = { challenge: string; now: string };

export type ChallengeStore = {
  insert(input: ChallengeInsert): Promise<void>;
  consume(input: ChallengeConsume): Promise<unknown>;
};

export async function saveChallenge({
  store,
  challenge,
  details,
  clock,
}: {
  store: ChallengeStore;
  challenge: string;
  details: ChallengeRecord;
  clock: Clock;
}): Promise<void> {
  const expiresAt = new Date(clock.now() + CHALLENGE_TTL_SECONDS * MILLISECONDS_PER_SECOND).toISOString();
  await store.insert({ challenge, details, now: new Date(clock.now()).toISOString(), expiresAt });
}

// NB ADR 0007: a challenge is single use; the delete that reads it is atomic, so two concurrent presentations cannot both succeed.
export async function consumeChallenge({
  store,
  challenge,
  kind,
  binding,
  clock,
}: {
  store: ChallengeStore;
  challenge: string;
  kind: ChallengeKind;
  binding: string;
  clock: Clock;
}): Promise<ChallengeRecord | null> {
  const row = await store.consume({ challenge, now: new Date(clock.now()).toISOString() });
  if (row === null) return null;
  const parsed = challengeRowSchema.safeParse(row);
  if (!parsed.success) return null;
  const record: ChallengeRecord = {
    kind: parsed.data.kind,
    binding: parsed.data.binding,
    ownerId: parsed.data.owner_id,
    displayName: parsed.data.display_name,
  };
  const isUsable = record.kind === kind && record.binding === binding;
  if (!isUsable) return null;
  return record;
}

export function challengeOfClientData({ clientDataJson }: { clientDataJson: string }): string | null {
  try {
    const clientData = clientDataSchema.safeParse(JSON.parse(isoBase64URL.toUTF8String(clientDataJson)));
    if (!clientData.success) return null;
    return clientData.data.challenge;
  } catch {
    return null;
  }
}
