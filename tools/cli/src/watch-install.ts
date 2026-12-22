import { spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  LAUNCHCTL_COMMAND,
  LAUNCHCTL_DOMAIN_PREFIX,
  LAUNCHCTL_NOT_LOADED_MARKER,
  WATCH_LAUNCH_AGENT_LABEL,
  WATCH_LAUNCH_AGENTS_SUBPATH,
  WATCH_LOG_FILE_NAME,
  WATCH_LOG_SUBPATH,
  WATCH_NOT_LOADED_STEP,
  WATCH_UNLOADED_STEP,
} from './constants';
import { launchAgentPlistOf } from './watch-launchd';

const PLIST_EXTENSION = '.plist';

export enum LaunchctlVerb {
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

function unloadStepOf({ bootout }: { bootout: LaunchctlResult }): string {
  if (bootout.succeeded) return WATCH_UNLOADED_STEP;
  if (bootout.stderr.includes(LAUNCHCTL_NOT_LOADED_MARKER)) return WATCH_NOT_LOADED_STEP;
  throw new Error(`launchctl bootout failed: ${bootout.stderr}`);
}

export async function installLaunchAgentOf({
  home,
  userId,
  programArguments,
  runLaunchctl,
}: {
  home: string;
  userId: number;
  programArguments: string[];
  runLaunchctl: RunLaunchctl;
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
  });
  const bootstrap = runLaunchctl([LaunchctlVerb.Bootstrap, domain, path]);
  if (!bootstrap.succeeded) {
    throw new Error(`launchctl bootstrap failed: ${bootstrap.stderr}. Load it by hand with: launchctl bootstrap ${domain} ${path}`);
  }
  return { path, steps: [unloadStep, `loaded ${WATCH_LAUNCH_AGENT_LABEL} from ${path}`] };
}
