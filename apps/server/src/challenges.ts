import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { z } from 'zod';
import { CHALLENGE_KEY_PREFIX, CHALLENGE_TTL_SECONDS, MILLISECONDS_PER_SECOND } from './constants';
import { ChallengeKind } from './enums';

const challengeRecordSchema = z.object({
  kind: z.enum(ChallengeKind),
  binding: z.string().min(1),
  ownerId: z.uuid().nullable(),
  displayName: z.string().nullable(),
  expiresAt: z.number(),
});

const clientDataSchema = z.object({ challenge: z.string().min(1) });

export type ChallengeRecord = z.infer<typeof challengeRecordSchema>;

export type ChallengeDetails = Pick<ChallengeRecord, 'kind' | 'binding' | 'ownerId' | 'displayName'>;

function keyOf({ challenge }: { challenge: string }): string {
  return `${CHALLENGE_KEY_PREFIX}${challenge}`;
}

export async function saveChallenge({
  env,
  challenge,
  details,
}: {
  env: Cloudflare.Env;
  challenge: string;
  details: ChallengeDetails;
}): Promise<void> {
  const record: ChallengeRecord = { ...details, expiresAt: Date.now() + CHALLENGE_TTL_SECONDS * MILLISECONDS_PER_SECOND };
  await env.OAUTH_KV.put(keyOf({ challenge }), JSON.stringify(record), { expirationTtl: CHALLENGE_TTL_SECONDS });
}

// NB ADR 0005: a challenge is single use; it is deleted the first time it is presented, whatever the outcome.
export async function consumeChallenge({
  env,
  challenge,
  kind,
  binding,
}: {
  env: Cloudflare.Env;
  challenge: string;
  kind: ChallengeKind;
  binding: string;
}): Promise<ChallengeRecord | null> {
  const key = keyOf({ challenge });
  const stored = await env.OAUTH_KV.get(key);
  if (stored === null) return null;
  await env.OAUTH_KV.delete(key);
  const record = challengeRecordSchema.safeParse(JSON.parse(stored));
  if (!record.success) return null;
  const isUsable = record.data.kind === kind && record.data.binding === binding && record.data.expiresAt > Date.now();
  if (!isUsable) return null;
  return record.data;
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
