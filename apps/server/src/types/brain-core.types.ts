import { AgentRole } from '@akasha/core';

export type BrainGrant = { role: AgentRole; clientId: string; allowedBoxes: string[] | null; isSetupNeeded: boolean };

export type BrainStorage = {
  snapshotMarker(): Promise<string>;
  restoreOnNextStart(marker: string): Promise<void>;
  clearWake(): Promise<void>;
  eraseAll(): Promise<void>;
  get<Value>(key: string): Promise<Value | undefined>;
  put<Value>(key: string, value: Value): Promise<void>;
  scheduleWake(timeMilliseconds: number): Promise<void>;
};

export type BrainRuntime = {
  storage: BrainStorage;
  abort(reason: string): void;
  applySchema(): Promise<void>;
};
