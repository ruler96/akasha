import type { StartCallbackServer } from './types/callback-server.types';
import type { Fetcher } from '@akasha/client';
import { parseArgs } from 'node:util';
import {
  CLAUDE_PRODUCT_NAME,
  CLAUDE_PROGRAM,
  ClaudeCommand,
  DEFAULT_URL,
  MARKETPLACE_NAME,
  MARKETPLACE_SOURCE,
  PLUGIN_NAME,
} from './auth-constants';
import { completedOf } from '@akasha/media-preparer';
import { CommandOutcomeKind } from '@akasha/core';
import type { CommandRunner } from '@akasha/core';
import { Command } from './constants';
import type { Keychain } from '@akasha/core';
import type { OAuthClientPort } from '@akasha/core';
import { runLogin } from './login-command';
import { hasSession, openSession } from './session';
import type { SessionLock } from '@akasha/core';
import { whoamiLines } from './whoami-command';
import { fetchWhoami } from '@akasha/core';
import { CommandFailure } from './command-failure';
import {
  type BrainConnector,
  type Environment,
  OutputTextKey,
  outputTemplateOf,
  outputTextOf,
  type Random,
  type RecordDigestPort,
} from '@akasha/core';
import type { SetupArguments } from './types/setup-command.types';

const SUCCESS_STATUS = 0;
const MARKETPLACE_LINE = new RegExp(`^\\W*${MARKETPLACE_NAME}\\s*$`, 'm');

export function parseSetupCommandLine({ argv }: { argv: string[] }): SetupArguments {
  const [command, ...rest] = argv;
  if (command !== Command.Setup) throw new CommandFailure({ key: OutputTextKey.UsageSetup, values: {} });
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
  if (status !== SUCCESS_STATUS)
    throw new CommandFailure({
      key: OutputTextKey.SetupCommandFailed,
      values: { command: `${CLAUDE_PROGRAM} ${args.join(' ')}`, status },
    });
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
  locale,
}: {
  runner: CommandRunner;
  marketplace: string;
  isInteractive: boolean;
  announce: (line: string) => void;
  locale: string;
}): Promise<void> {
  const isInstalled = await isClaudeInstalled({ runner });
  if (!isInstalled || !isInteractive) {
    announce(
      isInstalled
        ? outputTextOf({ key: OutputTextKey.SetupRunCommands, locale }).text
        : outputTemplateOf({ key: OutputTextKey.SetupToolMissing, locale, values: { tool: CLAUDE_PRODUCT_NAME } }).text,
    );
    [marketplaceAddArguments({ marketplace }), pluginInstallArguments()].forEach((args) =>
      announce(`  ${CLAUDE_PROGRAM} ${args.join(' ')}`),
    );
    return;
  }
  const marketplaces = await runClaude({ runner, args: [ClaudeCommand.Plugin, ClaudeCommand.Marketplace, ClaudeCommand.List] });
  if (!MARKETPLACE_LINE.test(marketplaces)) await runClaude({ runner, args: marketplaceAddArguments({ marketplace }) });
  const plugins = await runClaude({ runner, args: [ClaudeCommand.Plugin, ClaudeCommand.List] });
  if (!plugins.includes(PLUGIN_NAME)) await runClaude({ runner, args: pluginInstallArguments() });
  announce(outputTemplateOf({ key: OutputTextKey.SetupPluginInstalled, locale, values: { plugin: PLUGIN_NAME } }).text);
}

export async function runSetup({
  arguments: { marketplace, url },
  runner,
  keychain,
  lock,
  clock,
  fetcher,
  oauthClient,
  environment,
  isInteractive,
  openBrowser,
  announce,
  locale,
  startCallback,
  connectBrain,
  random,
  digest,
}: {
  arguments: SetupArguments;
  runner: CommandRunner;
  keychain: Keychain;
  lock: SessionLock;
  clock: () => number;
  fetcher: Fetcher;
  oauthClient: OAuthClientPort;
  environment: Environment;
  isInteractive: boolean;
  openBrowser: (target: { address: string }) => Promise<void>;
  announce: (line: string) => void;
  locale: string;
  startCallback: StartCallbackServer;
  connectBrain: BrainConnector;
  random: Random;
  digest: RecordDigestPort;
}): Promise<void> {
  await installPlugin({ runner, marketplace, isInteractive, announce, locale });
  const origin = oauthClient.originOfAddress({ address: url });
  if (!(await hasSession({ environment, origin, keychain })))
    await runLogin({ url, lock, keychain, oauthClient, fetcher, openBrowser, announce, locale, startCallback, random, digest });
  const opened = await openSession({ environment, origin, keychain, lock, oauthClient, fetcher, clock });
  whoamiLines({ whoami: await fetchWhoami({ brain: connectBrain(opened) }) }).forEach(announce);
}
