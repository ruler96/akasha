import type { WatchAction } from '../watch-command';

export type WatchArguments =
  | { action: WatchAction.Add; folder: string; box: string }
  | { action: WatchAction.Run; once: boolean }
  | { action: WatchAction.Status }
  | { action: WatchAction.Install };
