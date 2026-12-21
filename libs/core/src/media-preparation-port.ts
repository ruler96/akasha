import type { ProviderFailureKind } from './provider-failure';

export enum PreparationContainerStatus {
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

export type PreparedRenditionInfo = { name: string; mime: string; size: number };

export type PreparationStatus = {
  status: PreparationContainerStatus;
  reason: string | null;
  note: string | null;
  renditions: PreparedRenditionInfo[];
};

export type PreparationOutcome<Value> =
  { kind: PreparationOutcomeKind.Ok; value: Value } | { kind: PreparationOutcomeKind.Failed; failure: ProviderFailureKind; reason: string };

export type PreparedBytesOutcome = PreparationOutcome<ArrayBuffer>;

export interface MediaPreparationPort {
  upload(input: {
    instance: PreparationInstance;
    offset: number;
    mime: string;
    bytes: ArrayBuffer;
  }): Promise<PreparationOutcome<{ receivedBytes: number }>>;
  start(input: { instance: PreparationInstance; mime: string; size: number; extractText: boolean }): Promise<PreparationOutcome<null>>;
  status(input: { instance: PreparationInstance }): Promise<PreparationOutcome<PreparationStatus | null>>;
  tile(input: {
    instance: PreparationInstance;
    mime: string;
    size: number;
    bandCount: number;
  }): Promise<PreparationOutcome<PreparedRenditionInfo[]>>;
  download(input: { instance: PreparationInstance; name: string; size: number }): Promise<PreparedBytesOutcome>;
  cleanup(input: { instance: PreparationInstance }): Promise<PreparationOutcome<null>>;
}

export function okOutcomeOf<Value>({ value }: { value: Value }): PreparationOutcome<Value> {
  return { kind: PreparationOutcomeKind.Ok, value };
}

export function failedOutcomeOf({ failure, reason }: { failure: ProviderFailureKind; reason: string }): PreparationOutcome<never> {
  return { kind: PreparationOutcomeKind.Failed, failure, reason };
}

export function isFailedOutcome<Value>({ outcome }: { outcome: PreparationOutcome<Value> }): boolean {
  return outcome.kind === PreparationOutcomeKind.Failed;
}
