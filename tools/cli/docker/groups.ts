export type CheckResult = { name: string; pass: boolean; detail: string };

export enum ScenarioGroup {
  Cli = 'cli',
  MediaAbsent = 'media-absent',
  MediaPresent = 'media-present',
  Faults = 'faults',
  Expired = 'expired',
}

export enum ToolState {
  Present = 'present',
  Absent = 'absent',
}
