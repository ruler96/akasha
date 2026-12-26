import {
  fetchWhoami,
  outputTemplateOf,
  OutputTextKey,
  outputTextOf,
  type BrainConnection,
  type UserLocale,
  type Whoami,
} from '@akasha/core';
import { parseArgs } from 'node:util';
import { CommandFailure } from './command-failure';
import type { WhoamiArguments } from './types/whoami-command.types';

export function parseWhoamiCommandLine({ argv }: { argv: string[] }): WhoamiArguments {
  try {
    const { values } = parseArgs({ args: argv.slice(1), options: { verbose: { type: 'boolean' } }, strict: true });
    return { isVerbose: values.verbose === true };
  } catch (error: unknown) {
    throw new CommandFailure({ key: OutputTextKey.UsageWhoami, values: {}, cause: error });
  }
}

export async function userLocaleOfSession({ brain }: { brain: BrainConnection }): Promise<UserLocale> {
  return (await fetchWhoami({ brain })).userLocale;
}

export function whoamiLines({ whoami }: { whoami: Whoami }): string[] {
  const { locale, timeZone } = whoami.userLocale;
  const textOf = (key: OutputTextKey): string => outputTextOf({ key, locale }).text;
  return [
    `${whoami.server.name} ${whoami.server.version}`,
    outputTemplateOf({ key: OutputTextKey.WhoamiRole, locale, values: { role: whoami.role, scope: whoami.scope } }).text,
    outputTemplateOf({ key: OutputTextKey.WhoamiBoxes, locale, values: { boxes: whoami.boxes.length, pending: whoami.pendingEnrichment } })
      .text,
    `${textOf(OutputTextKey.LanguageLabel)}: ${locale}, ${textOf(OutputTextKey.TimeZoneLabel)}: ${timeZone}`,
  ];
}
