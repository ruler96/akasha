import type { ChallengeKind } from '../enums';

export type ChallengeRecord = { kind: ChallengeKind; binding: string; ownerId: string | null; displayName: string | null };
export type ChallengeInsert = { challenge: string; details: ChallengeRecord; now: string; expiresAt: string };
export type ChallengeConsume = { challenge: string; now: string };
export type ChallengeStore = {
  insert(input: ChallengeInsert): Promise<void>;
  consume(input: ChallengeConsume): Promise<unknown>;
};
