import type { ChildProcess } from 'node:child_process';
import type { CheckResult, ScenarioGroup, ToolState } from './groups';

export type Faults = {
  rateLimitedCalls: number;
  retryAfter: string;
  delayMilliseconds: number;
  failPartOnce: string;
  expireAfterBatches: string;
  nonJson: string;
  dropImportBatch: string;
  largeMediaBytes: string;
  corruptMedia: string;
};

export type GroupRun = { group: ScenarioGroup; faults: Faults; isMemoryConstrained?: boolean };

export type MatrixImage = {
  label: string;
  base: string;
  platform: string | null;
  prepare: string;
  tools: string;
  toolState: ToolState;
  groups: GroupRun[];
};

export type GroupResult = { image: string; group: ScenarioGroup; checks: CheckResult[]; problem: string | null };

export type RealServer = { child: ChildProcess; persistDirectory: string; output: () => string };
