import { applyD1Migrations, createExecutionContext, env, runInDurableObject, SELF, waitOnExecutionContext } from 'cloudflare:test';
import type { VerificationLanguage } from '@akasha/core';
import type { BrainStore } from '../../src/brain-store';
import { edgeExtractionIdentityOf } from '../../src/adapters/edge-extraction-adapter';
import { systemPause } from '../../src/adapters/pause-adapter';
import { sourceVerifierOf } from '../../src/adapters/source-verifier-adapter';
import { d1ChallengeStoreOf } from '../../src/adapters/d1-challenge-store';
import { d1DirectoryStoreOf } from '../../src/adapters/d1-directory-store';
import { d1OwnerDeletionStoreOf } from '../../src/adapters/d1-owner-deletion-store';
import { kvOauthStateStoreOf } from '../../src/adapters/owner-deletion-stores';
import type { TestOwner } from '../owners';

type BrainRun<Result> = (instance: BrainStore, state: DurableObjectState) => Result | Promise<Result>;

export { createExecutionContext, edgeExtractionIdentityOf, env, waitOnExecutionContext };

function transportNeverCalledOf(): never {
  throw new Error('estimating a cost never calls the transport');
}

export function estimatedVerificationCostUsd({ text, language }: { text: string; language: VerificationLanguage }): number {
  return sourceVerifierOf({
    key: null,
    transportOf: transportNeverCalledOf,
    pause: systemPause,
    recordPaidCall: async () => undefined,
  }).estimateCostUsd({ texts: [text], language });
}

export function workerFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return SELF.fetch(input, init);
}

export function brainOf({ owner }: { owner: TestOwner }) {
  return env.BRAIN.get(env.BRAIN.idFromName(owner.ownerId));
}

export function runInBrainOf<Result>({ owner, run }: { owner: TestOwner; run: BrainRun<Result> }): Promise<Result> {
  return runInDurableObject(brainOf({ owner }), run);
}

export function migrateDirectoryDatabase(): Promise<void> {
  return applyD1Migrations(env.DIRECTORY, env.TEST_MIGRATIONS);
}

export function directoryStoreOf() {
  return d1DirectoryStoreOf({ directory: env.DIRECTORY });
}

export function challengeStoreOf() {
  return d1ChallengeStoreOf({ directory: env.DIRECTORY });
}

export function ownerDeletionStoreOf() {
  return d1OwnerDeletionStoreOf({ directory: env.DIRECTORY });
}

export function oauthStateStoreOf({ oauthNamespace }: { oauthNamespace: KVNamespace }) {
  return kvOauthStateStoreOf({ oauthNamespace });
}
