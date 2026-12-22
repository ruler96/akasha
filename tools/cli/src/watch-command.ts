import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { Command } from './constants';

export enum WatchAction {
  Add = 'add',
  Run = 'run',
  Status = 'status',
}

export const WATCH_USAGE = 'usage: akasha watch add <folder> --box <slug> | akasha watch run | akasha watch status';

export type WatchArguments = { action: WatchAction; folder?: string; box?: string };

export function parseWatchCommandLine({ argv }: { argv: string[] }): WatchArguments {
  const [command, action, ...rest] = argv;
  if (command !== Command.Watch) throw new Error(WATCH_USAGE);
  if (action === WatchAction.Run) return { action: WatchAction.Run };
  if (action === WatchAction.Status) return { action: WatchAction.Status };
  if (action !== WatchAction.Add) throw new Error(WATCH_USAGE);
  const { values, positionals } = parseArgs({ args: rest, options: { box: { type: 'string' } }, allowPositionals: true, strict: true });
  const [folder] = positionals;
  if (folder === undefined || values.box === undefined) throw new Error(WATCH_USAGE);
  return { action: WatchAction.Add, folder: resolve(folder), box: values.box };
}
