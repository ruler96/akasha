import { callTool, type McpSession } from '@akasha/client';
import { Domain, MediaType, Sensitivity, Tool } from '@akasha/core';
import { z } from 'zod';
import { MCP_ADDRESS, NO_BOX_MESSAGE, REMEMBER_MODEL, REMEMBER_SOURCE_TITLE, StorageKey } from './constants';
import { accessTokenOf } from './extension-auth';
import { localValueOf } from './storage';

export type Box = { slug: string; domain: Domain; sensitivity: Sensitivity };

const boxesAnswer = z.array(z.object({ slug: z.string(), domain: z.enum(Domain), sensitivity: z.enum(Sensitivity) }));
const rememberedAnswer = z.object({ sourceId: z.string() });

export async function sessionOf(): Promise<McpSession> {
  return { serverUrl: MCP_ADDRESS, token: await accessTokenOf() };
}

export async function boxesOf({ session }: { session: McpSession }): Promise<Box[]> {
  return callTool({ session, fetcher: fetch, name: Tool.ListBoxes, toolArguments: {}, answer: boxesAnswer });
}

export async function rememberText({ text, pageAddress }: { text: string; pageAddress: string | undefined }): Promise<void> {
  const boxSlug = await localValueOf<string>({ key: StorageKey.SelectedBoxSlug });
  if (boxSlug === undefined) throw new Error(NO_BOX_MESSAGE);
  const session = await sessionOf();
  const box = (await boxesOf({ session })).find((candidate) => candidate.slug === boxSlug);
  if (box === undefined) throw new Error(NO_BOX_MESSAGE);
  await callTool({
    session,
    fetcher: fetch,
    name: Tool.Remember,
    toolArguments: {
      text,
      sourceType: MediaType.Note,
      title: REMEMBER_SOURCE_TITLE,
      url: pageAddress,
      model: REMEMBER_MODEL,
      box: box.slug,
      domain: box.domain,
      sensitivity: box.sensitivity,
    },
    answer: rememberedAnswer,
  });
}
