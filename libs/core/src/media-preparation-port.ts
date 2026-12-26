import { MEDIA_PREPARATION_INSTANCE_SEPARATOR } from './constants';
import type { ProviderFailureKind } from './provider-failure';

enum PreparationInstanceStatus {
  Idle = 'idle',
  Running = 'running',
  Done = 'done',
  Failed = 'failed',
}

export enum PreparationOutcomeKind {
  Ok = 'ok',
  Failed = 'failed',
}

export type PreparationInstance = { ownerId: string; sha256: string };

// NB ADR 0018: a preparation container is named by its owner and original, so no container is ever shared across owners.
export function preparationInstanceNameOf({ ownerId, sha256 }: PreparationInstance): string {
  return `${ownerId}${MEDIA_PREPARATION_INSTANCE_SEPARATOR}${sha256}`;
}

type PreparedRenditionInfo = { name: string; mime: string; size: number };

type PreparationStatus = {
  status: PreparationInstanceStatus;
  reason: string | null;
  note: string | null;
  renditions: PreparedRenditionInfo[];
};

export type PreparationOutcome<Value> =
  { kind: PreparationOutcomeKind.Ok; value: Value } | { kind: PreparationOutcomeKind.Failed; failure: ProviderFailureKind; reason: string };

type PreparedBytesOutcome = PreparationOutcome<ArrayBuffer>;

export function okOutcomeOf<Value>({ value }: { value: Value }): PreparationOutcome<Value> {
  return { kind: PreparationOutcomeKind.Ok, value };
}

export function failedOutcomeOf({ failure, reason }: { failure: ProviderFailureKind; reason: string }): PreparationOutcome<never> {
  return { kind: PreparationOutcomeKind.Failed, failure, reason };
}

export function isFailedOutcome<Value>({ outcome }: { outcome: PreparationOutcome<Value> }): boolean {
  return outcome.kind === PreparationOutcomeKind.Failed;
}
