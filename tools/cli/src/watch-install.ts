import {
  CommandOutcomeKind,
  FILE_MODE,
  outputTemplateOf,
  outputTextOf,
  OutputTextKey,
  SymlinkPolicy,
  WriteDisposition,
  type CommandRunner,
  type FileSystem,
} from '@akasha/core';
import { join } from 'node:path';
import {
  LAUNCHCTL_COMMAND,
  LAUNCHCTL_DOMAIN_PREFIX,
  LAUNCHCTL_NOT_LOADED_PATTERN,
  WATCH_LAUNCH_AGENT_LABEL,
  WATCH_LAUNCH_AGENTS_SUBPATH,
  WATCH_LOG_FILE_NAME,
  WATCH_LOG_SUBPATH,
} from './constants';
import { launchAgentPlistOf } from './watch-launchd';
import { CommandFailure } from './command-failure';

const PLIST_EXTENSION = '.plist';

enum LaunchctlVerb {
  Bootout = 'bootout',
  Bootstrap = 'bootstrap',
}

export type LaunchctlResult = { succeeded: boolean; stderr: string };
export type RunLaunchctl = (args: string[]) => Promise<LaunchctlResult>;

export function launchctlOf({ run }: { run: CommandRunner }): RunLaunchctl {
  return async (args) => {
    const outcome = await run({ program: LAUNCHCTL_COMMAND, args, input: null });
    if (outcome.kind !== CommandOutcomeKind.Completed) return { succeeded: false, stderr: outcome.kind };
    return { succeeded: outcome.status === 0, stderr: outcome.errorOutput };
  };
}

function unloadStepOf({ bootout, locale }: { bootout: LaunchctlResult; locale: string }): string {
  if (bootout.succeeded) return outputTextOf({ key: OutputTextKey.WatchAgentUnloaded, locale }).text;
  if (LAUNCHCTL_NOT_LOADED_PATTERN.test(bootout.stderr)) return outputTextOf({ key: OutputTextKey.WatchAgentNotLoaded, locale }).text;
  throw new CommandFailure({ key: OutputTextKey.LaunchctlBootoutFailed, values: { stderr: bootout.stderr } });
}

export async function installLaunchAgentOf({
  fileSystem,
  home,
  userId,
  programArguments,
  runLaunchctl,
  locale,
}: {
  fileSystem: FileSystem;
  home: string;
  userId: number;
  programArguments: string[];
  runLaunchctl: RunLaunchctl;
  locale: string;
}): Promise<{ path: string; steps: string[] }> {
  const agentsDirectory = join(home, ...WATCH_LAUNCH_AGENTS_SUBPATH);
  const logDirectory = join(home, ...WATCH_LOG_SUBPATH);
  const logPath = join(logDirectory, WATCH_LOG_FILE_NAME);
  const path = join(agentsDirectory, `${WATCH_LAUNCH_AGENT_LABEL}${PLIST_EXTENSION}`);
  const domain = `${LAUNCHCTL_DOMAIN_PREFIX}${userId}`;
  await fileSystem.makeDirectory({ path: agentsDirectory, mode: null });
  await fileSystem.makeDirectory({ path: logDirectory, mode: null });
  await fileSystem.writeText({
    path,
    text: launchAgentPlistOf({ label: WATCH_LAUNCH_AGENT_LABEL, programArguments, logPath }),
    mode: FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Refuse,
  });
  const bootout = await runLaunchctl([LaunchctlVerb.Bootout, `${domain}/${WATCH_LAUNCH_AGENT_LABEL}`]);
  const unloadStep = unloadStepOf({ bootout, locale });
  const bootstrap = await runLaunchctl([LaunchctlVerb.Bootstrap, domain, path]);
  if (!bootstrap.succeeded) {
    throw new CommandFailure({ key: OutputTextKey.LaunchctlBootstrapFailed, values: { stderr: bootstrap.stderr, domain, path } });
  }
  const loadedStep = outputTemplateOf({
    key: OutputTextKey.WatchAgentLoaded,
    locale,
    values: { label: WATCH_LAUNCH_AGENT_LABEL, path },
  }).text;
  return { path, steps: [unloadStep, loadedStep] };
}
