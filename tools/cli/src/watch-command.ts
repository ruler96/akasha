import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { Command } from './constants';
import { CommandFailure } from './command-failure';
import { OutputTextKey } from '@akasha/core';

export enum WatchAction {
  Add = 'add',
  Run = 'run',
  Status = 'status',
  Install = 'install',
}

export type WatchArguments =
  | { action: WatchAction.Add; folder: string; box: string }
  | { action: WatchAction.Run; once: boolean }
  | { action: WatchAction.Status }
  | { action: WatchAction.Install };

export function parseWatchCommandLine({ argv }: { argv: string[] }): WatchArguments {
  const [command, action, ...rest] = argv;
  if (command !== Command.Watch) throw new CommandFailure({ key: OutputTextKey.UsageWatch, values: {} });
  if (action === WatchAction.Run) {
    const { values } = parseArgs({ args: rest, options: { once: { type: 'boolean' } }, strict: true });
    return { action: WatchAction.Run, once: values.once === true };
  }
  if (action === WatchAction.Status) return { action: WatchAction.Status };
  if (action === WatchAction.Install) return { action: WatchAction.Install };
  if (action !== WatchAction.Add) throw new CommandFailure({ key: OutputTextKey.UsageWatch, values: {} });
  const { values, positionals } = parseArgs({ args: rest, options: { box: { type: 'string' } }, allowPositionals: true, strict: true });
  const [folder] = positionals;
  if (folder === undefined || values.box === undefined) throw new CommandFailure({ key: OutputTextKey.UsageWatch, values: {} });
  return { action: WatchAction.Add, folder: resolve(folder), box: values.box };
}
