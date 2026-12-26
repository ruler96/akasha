import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nodeProcessSpawnerOf } from '@akasha/process-adapters';
import { describe, expect, it } from 'vitest';
import { Platform } from './auth-constants';
import { launchAgentPlistOf } from './watch-launchd';

const LABEL = 'dev.akasha.watch.receipts';
const PROGRAM_ARGUMENTS = ['/usr/local/bin/akasha', 'watch', 'run', '/Users/someone/Receipts & more'];
const LOG_PATH = '/Users/someone/Library/Logs/akasha-watch.log';
const processSpawner = nodeProcessSpawnerOf();

describe('launchAgentPlistOf', () => {
  it('describes a LaunchAgent that starts at login and restarts when it stops, with the arguments escaped', () => {
    const plist = launchAgentPlistOf({ label: LABEL, programArguments: PROGRAM_ARGUMENTS, logPath: LOG_PATH });
    expect(plist).toContain(`<string>${LABEL}</string>`);
    expect(plist).toContain('<key>RunAtLoad</key>\n  <true/>');
    expect(plist).toContain('<key>KeepAlive</key>\n  <true/>');
    expect(plist).toContain('<string>/Users/someone/Receipts &amp; more</string>');
    expect(plist).toContain(`<string>${LOG_PATH}</string>`);
  });

  it.skipIf(process.platform !== Platform.Macos)('is a property list that plutil accepts', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'akasha-plist-'));
    const path = join(directory, `${LABEL}.plist`);
    await writeFile(path, launchAgentPlistOf({ label: LABEL, programArguments: PROGRAM_ARGUMENTS, logPath: LOG_PATH }));
    expect(processSpawner.executeSync({ program: 'plutil', args: ['-lint', path] }).stdout).toContain('OK');
  });
});
