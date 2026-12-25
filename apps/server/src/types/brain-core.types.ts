import type { AgentRole } from '@akasha/core';
import type { BrainCore } from '../brain-core';

export type BrainGrant = { role: AgentRole; clientId: string; allowedBoxes: string[] | null; isSetupNeeded: boolean };
type BrainStorage = {
  getCurrentBookmark(): Promise<string>;
  onNextSessionRestoreBookmark(bookmark: string): Promise<unknown>;
  deleteAlarm(): Promise<void>;
  deleteAll(): Promise<void>;
  get<Value>(key: string): Promise<Value | undefined>;
  put<Value>(key: string, value: Value): Promise<void>;
  setAlarm(scheduledTimeMilliseconds: number): Promise<void>;
};
export type BrainRuntime = {
  storage: BrainStorage;
  abort(reason: string): void;
  applySchema(): Promise<void>;
};
export type BrainPort = Pick<
  BrainCore,
  | 'reachableSlugs'
  | 'bookmark'
  | 'armRestore'
  | 'restart'
  | 'deleteAll'
  | 'countSources'
  | 'mediaSha256s'
  | 'registerMedia'
  | 'scheduleMediaExtraction'
  | 'runMediaExtractionSlice'
  | 'runEdgeExtractionSlice'
  | 'scheduleSourceVectors'
  | 'alarm'
  | 'serveMcp'
>;
