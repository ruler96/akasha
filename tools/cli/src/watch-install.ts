import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { WATCH_LAUNCH_AGENT_LABEL, WATCH_LAUNCH_AGENTS_SUBPATH, WATCH_LOG_FILE_NAME, WATCH_LOG_SUBPATH } from './constants';
import { launchAgentPlistOf } from './watch-launchd';

const PLIST_EXTENSION = '.plist';

export async function installLaunchAgentOf({ home, programArguments }: { home: string; programArguments: string[] }): Promise<string> {
  const agentsDirectory = join(home, ...WATCH_LAUNCH_AGENTS_SUBPATH);
  const logDirectory = join(home, ...WATCH_LOG_SUBPATH);
  const logPath = join(logDirectory, WATCH_LOG_FILE_NAME);
  const path = join(agentsDirectory, `${WATCH_LAUNCH_AGENT_LABEL}${PLIST_EXTENSION}`);
  await mkdir(agentsDirectory, { recursive: true });
  await mkdir(logDirectory, { recursive: true });
  await writeFile(path, launchAgentPlistOf({ label: WATCH_LAUNCH_AGENT_LABEL, programArguments, logPath }));
  return path;
}
