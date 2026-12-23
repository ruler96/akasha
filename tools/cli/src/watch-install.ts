import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { outputTemplateOf, outputTextOf, OutputTextKey } from '@akasha/core';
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
export type RunLaunchctl = (args: string[]) => LaunchctlResult;

export function runLaunchctl(args: string[]): LaunchctlResult {
  const result = spawnSync(LAUNCHCTL_COMMAND, args, { encoding: 'utf8' });
  if (result.error !== undefined) return { succeeded: false, stderr: result.error.message };
  return { succeeded: result.status === 0, stderr: result.stderr };
}

function unloadStepOf({ bootout, locale }: { bootout: LaunchctlResult; locale: string }): string {
  if (bootout.succeeded) return outputTextOf({ key: OutputTextKey.WatchAgentUnloaded, locale }).text;
  if (LAUNCHCTL_NOT_LOADED_PATTERN.test(bootout.stderr)) return outputTextOf({ key: OutputTextKey.WatchAgentNotLoaded, locale }).text;
  throw new CommandFailure({ key: OutputTextKey.LaunchctlBootoutFailed, values: { stderr: bootout.stderr } });
}

export async function installLaunchAgentOf({
  home,
  userId,
  programArguments,
  runLaunchctl,
  locale,
}: {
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
  await mkdir(agentsDirectory, { recursive: true });
  await mkdir(logDirectory, { recursive: true });
  await writeFile(path, launchAgentPlistOf({ label: WATCH_LAUNCH_AGENT_LABEL, programArguments, logPath }));
  const unloadStep = unloadStepOf({
    bootout: runLaunchctl([LaunchctlVerb.Bootout, `${domain}/${WATCH_LAUNCH_AGENT_LABEL}`]),
    locale,
  });
  const bootstrap = runLaunchctl([LaunchctlVerb.Bootstrap, domain, path]);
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
