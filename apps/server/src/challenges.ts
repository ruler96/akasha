import { systemClock, type Clock } from '@akasha/core';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { z } from 'zod';
import { d1SqlDatabaseOf } from './d1-sql-database';
import { CHALLENGE_TTL_SECONDS, MILLISECONDS_PER_SECOND } from './constants';
import { ChallengeKind } from './enums';
import { directoryOf } from './config';

const challengeRowSchema = z.object({
  kind: z.enum(ChallengeKind),
  binding: z.string().min(1),
  owner_id: z.uuid().nullable(),
  display_name: z.string().nullable(),
});

const clientDataSchema = z.object({ challenge: z.string().min(1) });

export type ChallengeRecord = { kind: ChallengeKind; binding: string; ownerId: string | null; displayName: string | null };

export async function saveChallenge({
  env,
  challenge,
  details,
  clock = systemClock,
}: {
  env: Cloudflare.Env;
  challenge: string;
  details: ChallengeRecord;
  clock?: Clock;
}): Promise<void> {
  const expiresAt = new Date(clock.now() + CHALLENGE_TTL_SECONDS * MILLISECONDS_PER_SECOND).toISOString();
  await d1SqlDatabaseOf({ directory: directoryOf({ env }) }).transaction([
    { sql: 'DELETE FROM challenges WHERE expires_at <= ?', params: [new Date(clock.now()).toISOString()] },
    {
      sql: 'INSERT INTO challenges (challenge, kind, binding, owner_id, display_name, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      params: [challenge, details.kind, details.binding, details.ownerId, details.displayName, expiresAt],
    },
  ]);
}

// NB ADR 0007: a challenge is single use; the delete that reads it is atomic, so two concurrent presentations cannot both succeed.
export async function consumeChallenge({
  env,
  challenge,
  kind,
  binding,
  clock = systemClock,
}: {
  env: Cloudflare.Env;
  challenge: string;
  kind: ChallengeKind;
  binding: string;
  clock?: Clock;
}): Promise<ChallengeRecord | null> {
  const row = await d1SqlDatabaseOf({ directory: directoryOf({ env }) }).first<unknown>({
    sql: 'DELETE FROM challenges WHERE challenge = ? AND expires_at > ? RETURNING kind, binding, owner_id, display_name',
    params: [challenge, new Date(clock.now()).toISOString()],
  });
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
