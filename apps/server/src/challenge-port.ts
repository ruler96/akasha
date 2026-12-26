import { type ChallengeInsert, type ChallengeConsume } from './types/challenges.types';

export type ChallengeStore = {
  insert(input: ChallengeInsert): Promise<void>;
  consume(input: ChallengeConsume): Promise<unknown>;
};
