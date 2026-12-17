import { Tool } from '@akasha/core';
import { z } from 'zod';
import { UNTRUSTED_OPENING_TAG } from '@akasha/cli/src/auth-constants';
import { untrustedContentOf } from '@akasha/cli/src/protocol-client';
import { COMPACT_FOOTER_PREFIX, COMPACT_HEADER_SEPARATOR, LINE_SEPARATOR } from './constants';

const structuredSearchSchema = z.object({ sources: z.array(z.object({ sourceId: z.string() })) });
const sourcePageSchema = z.object({ sourceId: z.string(), text: z.string(), nextOffset: z.number().nullable() });
const INDENTATION = /^\s/;
const SINGLE_WORD = /^\S+$/;

export type SourcePage = z.infer<typeof sourcePageSchema>;

export function contentOf({ text }: { text: string }): string {
  return text.includes(UNTRUSTED_OPENING_TAG) ? untrustedContentOf({ text }) : text;
}

function jsonOrNull({ content }: { content: string }): unknown {
  try {
    return JSON.parse(content);
  } catch {
    return null;
  }
}

function compactSourceIds({ content }: { content: string }): string[] {
  return content
    .split(LINE_SEPARATOR)
    .filter((line) => line.length > 0 && !INDENTATION.test(line) && !line.startsWith(COMPACT_FOOTER_PREFIX))
    .map((line) => line.split(COMPACT_HEADER_SEPARATOR)[0])
    .filter((sourceId): sourceId is string => sourceId !== undefined && SINGLE_WORD.test(sourceId));
}

export function searchSourceIds({ text }: { text: string }): string[] {
  const content = contentOf({ text });
  const structured = structuredSearchSchema.safeParse(jsonOrNull({ content }));
  if (structured.success) return structured.data.sources.map(({ sourceId }) => sourceId);
  return compactSourceIds({ content });
}

export function parseSourcePage({ text }: { text: string }): SourcePage {
  return sourcePageSchema.parse(JSON.parse(contentOf({ text })));
}

export function sourceIdsOfCall({ tool, text, isError }: { tool: string; text: string | null; isError: boolean }): string[] {
  if (text === null || isError) return [];
  if (tool === Tool.Search) return searchSourceIds({ text });
  if (tool !== Tool.ReadSource) return [];
  const page = sourcePageSchema.safeParse(jsonOrNull({ content: contentOf({ text }) }));
  return page.success ? [page.data.sourceId] : [];
}
