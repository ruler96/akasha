import {
  DEFAULT_LOCALE,
  DEFAULT_TIME_ZONE,
  LocaleSource,
  outputTemplateOf,
  OutputTextKey,
  outputTextOf,
  Tool,
  type BrainConnection,
  type UserLocale,
} from '@akasha/core';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { CommandFailure } from './command-failure';

const userLocaleSchema = z.object({
  locale: z.string(),
  timeZone: z.string(),
  localeSource: z.enum(LocaleSource),
  timeZoneSource: z.enum(LocaleSource),
});

const statusSchema = z.object({
  server: z.object({ name: z.string(), version: z.string() }),
  role: z.string(),
  scope: z.string(),
  boxes: z.array(z.object({ slug: z.string() })),
  pendingEnrichment: z.number(),
  userLocale: userLocaleSchema.optional(),
});

export const FALLBACK_USER_LOCALE: UserLocale = {
  locale: DEFAULT_LOCALE,
  timeZone: DEFAULT_TIME_ZONE,
  localeSource: LocaleSource.Fallback,
  timeZoneSource: LocaleSource.Fallback,
};

export type Whoami = Omit<z.infer<typeof statusSchema>, 'userLocale'> & { userLocale: UserLocale };

export type WhoamiArguments = { isVerbose: boolean };

export function parseWhoamiCommandLine({ argv }: { argv: string[] }): WhoamiArguments {
  try {
    const { values } = parseArgs({ args: argv.slice(1), options: { verbose: { type: 'boolean' } }, strict: true });
    return { isVerbose: values.verbose === true };
  } catch (error: unknown) {
    throw new CommandFailure({ key: OutputTextKey.UsageWhoami, values: {}, cause: error });
  }
}

export async function fetchWhoami({ brain }: { brain: BrainConnection }): Promise<Whoami> {
  const status = await brain.callTool({ name: Tool.Status, toolArguments: {}, parse: (value) => statusSchema.parse(value) });
  return whoamiOf({ status });
}

export function whoamiOf({ status }: { status: z.infer<typeof statusSchema> }): Whoami {
  if (status.userLocale === undefined) return { ...status, userLocale: FALLBACK_USER_LOCALE };
  return { ...status, userLocale: status.userLocale };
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
