import { CommandOutcomeKind, DEFAULT_LOCALE, PORTUGUESE_LOCALE, type CommandOutcome } from '@akasha/core';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { nodeFileSystemOf } from './adapters/node-adapters';
import { installLaunchAgentOf, type LaunchctlResult } from './watch-install';

const PROGRAM_ARGUMENTS = ['/usr/local/bin/node', '/usr/local/bin/akasha', 'watch', 'run'];
const USER_ID = 501;
const NOT_LOADED_STDERR = 'Boot-out failed: 3: No such process';
const BOOTSTRAP_FAILED_STDERR = 'Bootstrap failed: 5: Input/output error';
const SUCCESS: LaunchctlResult = { succeeded: true, stderr: '' };
const SUCCESS_STATUS = 0;
const FAILURE_STATUS = 1;

function outcomeOf({ result }: { result: LaunchctlResult }): CommandOutcome {
  return {
    kind: CommandOutcomeKind.Completed,
    status: result.succeeded ? SUCCESS_STATUS : FAILURE_STATUS,
    output: '',
    errorOutput: result.stderr,
  };
}

async function installWith({
  bootout,
  bootstrap,
  locale = DEFAULT_LOCALE,
}: {
  bootout: LaunchctlResult;
  bootstrap: LaunchctlResult;
  locale?: string;
}) {
  const home = await mkdtemp(join(tmpdir(), 'akasha-install-'));
  const calls: string[][] = [];
  const outcome = await installLaunchAgentOf({
    locale,
    fileSystem: nodeFileSystemOf(),
    home,
    userId: USER_ID,
    programArguments: PROGRAM_ARGUMENTS,
    runCommand: async ({ args }) => {
      calls.push(args);
      return outcomeOf({ result: args[0] === 'bootout' ? bootout : bootstrap });
    },
  });
  return { home, outcome, calls };
}

describe('installLaunchAgentOf', () => {
  it('writes the plist, unloads the running agent, loads the new one, and reports both steps', async () => {
    const { home, outcome, calls } = await installWith({ bootout: SUCCESS, bootstrap: SUCCESS });

    expect(outcome.path).toBe(join(home, 'Library', 'LaunchAgents', 'dev.akasha.watch.plist'));
    expect(calls).toEqual([
      ['bootout', `gui/${USER_ID}/dev.akasha.watch`],
      ['bootstrap', `gui/${USER_ID}`, outcome.path],
    ]);
    expect(outcome.steps).toEqual(['unloaded the running watch agent', `loaded dev.akasha.watch from ${outcome.path}`]);
    const plist = await readFile(outcome.path, 'utf8');
    expect(plist).toContain('<string>/usr/local/bin/akasha</string>');
  });

  it('ignores a bootout that finds no running agent, and still loads the new one', async () => {
    const { outcome } = await installWith({ bootout: { succeeded: false, stderr: NOT_LOADED_STDERR }, bootstrap: SUCCESS });

    expect(outcome.steps).toEqual(['no running watch agent to unload', `loaded dev.akasha.watch from ${outcome.path}`]);
  });

  it('fails with the real launchctl error and the command to run by hand when the load fails', async () => {
    const failure = installWith({ bootout: SUCCESS, bootstrap: { succeeded: false, stderr: BOOTSTRAP_FAILED_STDERR } });

    await expect(failure).rejects.toThrow(BOOTSTRAP_FAILED_STDERR);
    await expect(failure).rejects.toThrow(`launchctl bootstrap gui/${USER_ID} `);
  });

  it('reports the steps in Portuguese', async () => {
    const { outcome } = await installWith({ bootout: SUCCESS, bootstrap: SUCCESS, locale: PORTUGUESE_LOCALE });
    expect(outcome.steps).toEqual(['agente de observação em execução descarregado', `dev.akasha.watch carregado de ${outcome.path}`]);
  });
});
