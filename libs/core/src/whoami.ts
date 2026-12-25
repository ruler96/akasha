import { z } from 'zod';
import { DEFAULT_LOCALE, DEFAULT_TIME_ZONE, LocaleSource, type UserLocale } from './locale';
import { Tool } from './tool';
import type { BrainConnection } from './brain-connection';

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

export async function fetchWhoami({ brain }: { brain: BrainConnection }): Promise<Whoami> {
  const status = await brain.callTool({ name: Tool.Status, toolArguments: {}, parse: (value) => statusSchema.parse(value) });
  return whoamiOf({ status });
}

export function whoamiOf({ status }: { status: z.infer<typeof statusSchema> }): Whoami {
  if (status.userLocale === undefined) return { ...status, userLocale: FALLBACK_USER_LOCALE };
  return { ...status, userLocale: status.userLocale };
}
