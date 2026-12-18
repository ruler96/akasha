import { SOURCE_PAGE_MAX_CHARACTERS, Tool } from '@akasha/core';
import { FIRST_PAGE_OFFSET, SEARCH_LIMIT } from './constants';
import type { Gateway } from './gateway';
import { parseSourcePage, searchSourceIds } from './tool-results';

export type SearchRunner = {
  search: (input: { terms: string[]; question?: string }) => Promise<string[]>;
  readText: (input: { sourceId: string }) => Promise<string>;
};

function textOrFailure({ tool, text, isError }: { tool: string; text: string | null; isError: boolean }): string {
  if (text === null || isError) throw new Error(`Tool ${tool} answered with an error`);
  return text;
}

export function createSearchRunner({ gateway }: { gateway: Gateway }): SearchRunner {
  const searches = new Map<string, Promise<string[]>>();
  const texts = new Map<string, Promise<string>>();

  async function readPages({ sourceId, offset }: { sourceId: string; offset: number }): Promise<string> {
    const reply = await gateway.callTool({ tool: Tool.ReadSource, args: { sourceId, offset, limit: SOURCE_PAGE_MAX_CHARACTERS } });
    const page = parseSourcePage({ text: textOrFailure({ tool: Tool.ReadSource, text: reply.text, isError: reply.isError }) });
    if (page.nextOffset === null) return page.text;
    return `${page.text}${await readPages({ sourceId, offset: page.nextOffset })}`;
  }

  async function runSearch({ terms, question }: { terms: string[]; question?: string }): Promise<string[]> {
    const reply = await gateway.callTool({ tool: Tool.Search, args: { terms, question, limit: SEARCH_LIMIT } });
    return searchSourceIds({ text: textOrFailure({ tool: Tool.Search, text: reply.text, isError: reply.isError }) });
  }

  function remembered<Value>({
    store,
    key,
    produce,
  }: {
    store: Map<string, Promise<Value>>;
    key: string;
    produce: () => Promise<Value>;
  }): Promise<Value> {
    const known = store.get(key);
    if (known !== undefined) return known;
    const started = produce();
    store.set(key, started);
    return started;
  }

  return {
    search: ({ terms, question }) =>
      remembered({ store: searches, key: JSON.stringify([question, terms]), produce: () => runSearch({ terms, question }) }),
    readText: ({ sourceId }) =>
      remembered({ store: texts, key: sourceId, produce: () => readPages({ sourceId, offset: FIRST_PAGE_OFFSET }) }),
  };
}
