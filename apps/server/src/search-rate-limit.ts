import {
  type Clock,
  recentReadsStatement,
  SEARCH_RATE_LIMIT,
  SEARCH_RATE_WINDOW_MS,
  systemClock,
  Tool,
  type SqlDatabase,
} from '@akasha/core';
import { MILLISECONDS_PER_SECOND } from './constants';
import { instantBefore } from './time';

export async function searchRetryAfterSeconds({
  clock = systemClock,
  database,
}: {
  clock?: Clock;
  database: SqlDatabase;
}): Promise<number | null> {
  const since = instantBefore({ clock, milliseconds: SEARCH_RATE_WINDOW_MS });
  const recent = await database.all<{ happenedAt: string }>(recentReadsStatement({ tool: Tool.Search, since, limit: SEARCH_RATE_LIMIT }));
  if (recent.length < SEARCH_RATE_LIMIT) return null;
  const [oldest] = recent;
  if (oldest === undefined) throw new Error('Search window reported a full count without rows');
  const releaseInstant = Date.parse(oldest.happenedAt) + SEARCH_RATE_WINDOW_MS;
  return Math.max(1, Math.ceil((releaseInstant - clock.now()) / MILLISECONDS_PER_SECOND));
}
