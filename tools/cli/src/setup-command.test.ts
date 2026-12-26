import { cliOauthPortsOf } from './cli-wiring';
import { DEFAULT_LOCALE, PORTUGUESE_LOCALE } from '@akasha/core';
import { systemClock } from '@akasha/clock-adapters';
import { callbackServerStarterOf } from './callback-server';
import { nodeLoopbackListener } from '@akasha/loopback-listener-adapters';

const startCallbackServer = callbackServerStarterOf({ listen: nodeLoopbackListener() });
import { describe, expect, it } from 'vitest';
import { CommandOutcomeKind } from '@akasha/core';
import type { CommandRunner } from '@akasha/core';
import { AUTHORIZATION_CODE, createFakeAuthServer, createFakeStatusBrain, ORIGIN } from '../test/fakes/fake-auth-server';
import { createFakeKeychain } from '../test/fakes/fake-keychain';
import { createSerialLock } from '../test/fakes/fake-session-lock';
import { installPlugin, parseSetupCommandLine, runSetup } from './setup-command';
import { fakeRandom } from '../test/fakes/fake-random';
import { SHA256_RECORD_DIGEST } from '../test/fakes/sha256-record-digest';
import { fakeEnvironmentOf } from '../test/fakes/fake-environment';

const { oauthClient } = cliOauthPortsOf();

const MARKETPLACE = 'ruler96/akasha';

type Claude = { runner: CommandRunner; calls: string[]; marketplaces: string[]; plugins: string[] };

function fakeClaude({ isInstalled = true }: { isInstalled?: boolean } = {}): Claude {
  const calls: string[] = [];
  const marketplaces = ['claude-plugins-official'];
  const plugins: string[] = [];
  const runner: CommandRunner = async ({ program, args }) => {
    if (!isInstalled) throw new Error('spawn claude ENOENT');
    const command = args.join(' ');
    calls.push(`${program} ${command}`);
    if (command === 'plugin marketplace list')
      return {
        kind: CommandOutcomeKind.Completed,
        status: 0,
        errorOutput: '',
        output: marketplaces.map((name) => `  ❯ ${name}\n    Source: x`).join('\n'),
      };
    if (command === 'plugin list')
      return {
        kind: CommandOutcomeKind.Completed,
        status: 0,
        errorOutput: '',
        output: plugins.map((name) => `  ❯ ${name}\n    Version: 1`).join('\n'),
      };
    if (command.startsWith('plugin marketplace add')) marketplaces.push('akasha');
    if (command.startsWith('plugin install')) plugins.push('akasha@akasha');
    return { kind: CommandOutcomeKind.Completed, status: 0, errorOutput: '', output: '' };
  };
  return { runner, calls, marketplaces, plugins };
}

const changingCalls = (claude: Claude): string[] => claude.calls.filter((call) => call.includes(' add ') || call.includes(' install '));

describe('setup', () => {
  it('adds the marketplace and installs the plugin once, however often it runs', async () => {
    const claude = fakeClaude();
    const options = {
      runner: claude.runner,
      marketplace: MARKETPLACE,
      isInteractive: true,
      announce: () => undefined,
      locale: DEFAULT_LOCALE,
      startCallback: startCallbackServer,
      connectBrain: createFakeStatusBrain,
    };
    await installPlugin(options);
    await installPlugin(options);
    expect(changingCalls(claude)).toEqual([`claude plugin marketplace add ${MARKETPLACE}`, 'claude plugin install akasha@akasha']);
  });

  it('prints the exact commands and changes nothing when not interactive', async () => {
    const claude = fakeClaude();
    const lines: string[] = [];
    await installPlugin({
      locale: DEFAULT_LOCALE,
      runner: claude.runner,
      marketplace: MARKETPLACE,
      isInteractive: false,
      announce: (line) => lines.push(line),
    });
    expect(lines).toContain(`  claude plugin marketplace add ${MARKETPLACE}`);
    expect(lines).toContain('  claude plugin install akasha@akasha');
    expect(changingCalls(claude)).toEqual([]);
  });

  it('prints the commands when Claude Code is not on the PATH', async () => {
    const claude = fakeClaude({ isInstalled: false });
    const lines: string[] = [];
    await installPlugin({
      locale: DEFAULT_LOCALE,
      runner: claude.runner,
      marketplace: './plugin',
      isInteractive: true,
      announce: (line) => lines.push(line),
    });
    expect(lines[0]).toContain('not found');
    expect(lines).toContain('  claude plugin marketplace add ./plugin');
  });

  it('signs in when the keychain is empty, then proves it with whoami, and skips the sign-in the second time', async () => {
    const server = createFakeAuthServer();
    const keychain = createFakeKeychain();
    const claude = fakeClaude();
    const lines: string[] = [];
    const openBrowser = async ({ address }: { address: string }): Promise<void> => {
      const { redirectUri, state } = server.authorize({ address });
      await fetch(`${redirectUri}?state=${state}&code=${AUTHORIZATION_CODE}`);
    };
    const options = {
      arguments: { marketplace: MARKETPLACE, url: ORIGIN },
      runner: claude.runner,
      keychain,
      lock: createSerialLock(),
      clock: systemClock.now,
      fetcher: server.fetcher,
      oauthClient,
      environment: fakeEnvironmentOf({ values: {} }),
      isInteractive: true,
      openBrowser,
      announce: (line: string) => lines.push(line),
      locale: DEFAULT_LOCALE,
      startCallback: startCallbackServer,
      connectBrain: createFakeStatusBrain,
      random: fakeRandom,
      digest: SHA256_RECORD_DIGEST,
    };
    await runSetup(options);
    await runSetup(options);
    expect(server.registrations).toHaveLength(1);
    expect(lines.filter((line) => line.startsWith('role: owner'))).toHaveLength(2);
    expect(changingCalls(claude)).toHaveLength(2);
  });

  it('parses the marketplace and the address', () => {
    expect(parseSetupCommandLine({ argv: ['setup'] })).toEqual({ marketplace: MARKETPLACE, url: 'https://akasha.dhyegocalota.com.br' });
    expect(parseSetupCommandLine({ argv: ['setup', '--marketplace', '.', '--url', ORIGIN] })).toEqual({ marketplace: '.', url: ORIGIN });
  });

  it('prints the commands in Portuguese when the person reads Portuguese', async () => {
    const claude = fakeClaude();
    const lines: string[] = [];
    await installPlugin({
      locale: PORTUGUESE_LOCALE,
      runner: claude.runner,
      marketplace: MARKETPLACE,
      isInteractive: false,
      announce: (line) => lines.push(line),
    });
    expect(lines[0]).toBe('Rode estes comandos para instalar o plugin:');
    const installed: string[] = [];
    await installPlugin({
      locale: PORTUGUESE_LOCALE,
      runner: claude.runner,
      marketplace: MARKETPLACE,
      isInteractive: true,
      announce: (line) => installed.push(line),
    });
    expect(installed).toEqual(['O plugin akasha@akasha está instalado']);
  });
});
