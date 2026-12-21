import { AgentRole, SEARCH_RATE_LIMIT, SEARCH_RATE_WINDOW_MS, Tool, type SqlDatabase } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { withBrain } from './brain';
import { primaryOwner } from './owners';
import { callTool, obtainToken, toolError } from './client';
import { embedEverySource } from './seed';
import { HASHING_EMBEDDER } from './hashing-embedder';
import { MILLISECONDS_PER_SECOND } from '../src/constants';
import { searchRetryAfterSeconds } from '../src/search-rate-limit';

const SEARCH_RATE_LIMIT_TEST_TIMEOUT_MILLISECONDS = 60 * 1000;

describe('search is rate limited per owner', () => {
  it(
    'refuses a search once the owner has used the window, because each new question costs an embedding call',
    async () => {
      await withBrain({ owner: primaryOwner(), work: (database) => embedEverySource({ database, embedder: HASHING_EMBEDDER }) });
      const { access_token: token } = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
      const questions = Array.from({ length: SEARCH_RATE_LIMIT }, (_, index) => `question ${index}`);
      await questions.reduce(async (previous, question) => {
        await previous;
        await callTool({ token, name: Tool.Search, args: { terms: ['zebra'], question } });
      }, Promise.resolve());
      const refused = toolError(await callTool({ token, name: Tool.Search, args: { terms: ['zebra'], question: 'one more' } }));
      expect(refused).toContain('rate limit');
    },
    SEARCH_RATE_LIMIT_TEST_TIMEOUT_MILLISECONDS,
  );
});

describe('the search window reads time from the injected clock', () => {
  it('answers with the seconds left until the oldest search leaves the window', async () => {
    const searchedAt = Date.parse('2026-01-01T00:00:00.000Z');
    const secondsLeft = 10;
    const recentSearches = Array.from({ length: SEARCH_RATE_LIMIT }, () => ({ happenedAt: new Date(searchedAt).toISOString() }));
    const database = { all: async () => recentSearches } as unknown as SqlDatabase;
    const clock = { now: () => searchedAt + SEARCH_RATE_WINDOW_MS - secondsLeft * MILLISECONDS_PER_SECOND };
    expect(await searchRetryAfterSeconds({ clock, database })).toBe(secondsLeft);
  });
});
