import type { startCallbackServer } from './callback-server';
import { originOfAddress, type Fetcher } from '@akasha/client';
import { parseArgs } from 'node:util';
import { CLAUDE_PROGRAM, ClaudeCommand, DEFAULT_URL, MARKETPLACE_NAME, MARKETPLACE_SOURCE, PLUGIN_NAME } from './auth-constants';
import { CommandOutcomeKind, completedOf } from '@akasha/media-preparer';
import type { CommandRunner } from '@akasha/media-preparer';
import { Command, SETUP_USAGE } from './constants';
import type { Keychain } from './keychain';
import { runLogin } from './login-command';
import { hasEnvironmentToken, openSession, type SessionEnvironment } from './session';
import type { SessionLock } from './session-lock';
import { fetchWhoami, whoamiLines } from './whoami-command';

const SUCCESS_STATUS = 0;
const MARKETPLACE_LINE = new RegExp(`^\\W*${MARKETPLACE_NAME}\\s*$`, 'm');

export type SetupArguments = { marketplace: string; url: string };

export function parseSetupCommandLine({ argv }: { argv: string[] }): SetupArguments {
  const [command, ...rest] = argv;
  if (command !== Command.Setup) throw new Error(SETUP_USAGE);
  const { values } = parseArgs({ args: rest, options: { marketplace: { type: 'string' }, url: { type: 'string' } }, strict: true });
  return {
    marketplace: values.marketplace === undefined ? MARKETPLACE_SOURCE : values.marketplace,
    url: values.url === undefined ? DEFAULT_URL : values.url,
  };
}

function marketplaceAddArguments({ marketplace }: { marketplace: string }): string[] {
  return [ClaudeCommand.Plugin, ClaudeCommand.Marketplace, ClaudeCommand.Add, marketplace];
}

function pluginInstallArguments(): string[] {
  return [ClaudeCommand.Plugin, ClaudeCommand.Install, PLUGIN_NAME];
}

async function runClaude({ runner, args }: { runner: CommandRunner; args: string[] }): Promise<string> {
  const { status, output } = completedOf({
    program: CLAUDE_PROGRAM,
    outcome: await runner({ program: CLAUDE_PROGRAM, args, input: null }),
  });
  if (status !== SUCCESS_STATUS) throw new Error(`${CLAUDE_PROGRAM} ${args.join(' ')} failed with status ${status}`);
  return output;
}

async function isClaudeInstalled({ runner }: { runner: CommandRunner }): Promise<boolean> {
  const outcome = await runner({ program: CLAUDE_PROGRAM, args: [ClaudeCommand.Version], input: null }).catch(() => null);
  return outcome !== null && outcome.kind === CommandOutcomeKind.Completed && outcome.status === SUCCESS_STATUS;
}

export async function installPlugin({
  runner,
  marketplace,
  isInteractive,
  announce,
}: {
  runner: CommandRunner;
  marketplace: string;
  isInteractive: boolean;
  announce: (line: string) => void;
}): Promise<void> {
  const isInstalled = await isClaudeInstalled({ runner });
  if (!isInstalled || !isInteractive) {
    announce(isInstalled ? 'Run these commands to install the plugin:' : 'Claude Code was not found on the PATH; install it, then run:');
    [marketplaceAddArguments({ marketplace }), pluginInstallArguments()].forEach((args) =>
      announce(`  ${CLAUDE_PROGRAM} ${args.join(' ')}`),
    );
    return;
  }
  const marketplaces = await runClaude({ runner, args: [ClaudeCommand.Plugin, ClaudeCommand.Marketplace, ClaudeCommand.List] });
  if (!MARKETPLACE_LINE.test(marketplaces)) await runClaude({ runner, args: marketplaceAddArguments({ marketplace }) });
  const plugins = await runClaude({ runner, args: [ClaudeCommand.Plugin, ClaudeCommand.List] });
  if (!plugins.includes(PLUGIN_NAME)) await runClaude({ runner, args: pluginInstallArguments() });
  announce(`Plugin ${PLUGIN_NAME} is installed`);
}

export async function runSetup({
  arguments: { marketplace, url },
  runner,
  keychain,
  lock,
  clock,
  fetcher,
  environment,
  isInteractive,
  openBrowser,
  announce,
  startCallback,
}: {
  arguments: SetupArguments;
  runner: CommandRunner;
  keychain: Keychain;
  lock: SessionLock;
  clock: () => number;
  fetcher: Fetcher;
  environment: SessionEnvironment;
  isInteractive: boolean;
  openBrowser: (target: { address: string }) => Promise<void>;
  announce: (line: string) => void;
  startCallback: typeof startCallbackServer;
}): Promise<void> {
  await installPlugin({ runner, marketplace, isInteractive, announce });
  const origin = originOfAddress({ address: url });
  const isSignedIn = hasEnvironmentToken({ environment }) || (await keychain.read({ host: new URL(origin).host })) !== null;
  if (!isSignedIn) await runLogin({ url, lock, keychain, fetcher, openBrowser, announce, startCallback });
  const { session, fetcher: authorizedFetcher } = await openSession({ environment, origin, keychain, lock, fetcher, clock });
  whoamiLines({ whoami: await fetchWhoami({ session, fetcher: authorizedFetcher }) }).forEach(announce);
}
