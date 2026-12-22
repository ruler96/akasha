import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { installLaunchAgentOf } from './watch-install';

const PROGRAM_ARGUMENTS = ['/usr/local/bin/node', '/usr/local/bin/akasha', 'watch', 'run'];

describe('installLaunchAgentOf', () => {
  it('writes the watch launch agent into the user LaunchAgents folder and returns its path', async () => {
    const home = await mkdtemp(join(tmpdir(), 'akasha-install-'));

    const path = await installLaunchAgentOf({ home, programArguments: PROGRAM_ARGUMENTS });

    expect(path).toBe(join(home, 'Library', 'LaunchAgents', 'dev.akasha.watch.plist'));
    const plist = await readFile(path, 'utf8');
    expect(plist).toContain('<string>/usr/local/bin/akasha</string>');
    expect(plist).toContain(join(home, 'Library', 'Logs', 'akasha-watch.log'));
  });
});
