import { type AuditLog, type Clock, SEARCH_RATE_LIMIT, SEARCH_RATE_WINDOW_MS, Tool } from '@akasha/core';
import { MILLISECONDS_PER_SECOND } from './constants';
import { instantBefore } from './time';

export async function searchRetryAfterSeconds({
  clock,
  auditLog,
}: {
  clock: Clock;
  auditLog: Pick<AuditLog, 'recentReads'>;
}): Promise<number | null> {
  const since = instantBefore({ clock, milliseconds: SEARCH_RATE_WINDOW_MS });
  const recent = await auditLog.recentReads({ tool: Tool.Search, since, limit: SEARCH_RATE_LIMIT });
  if (recent.length < SEARCH_RATE_LIMIT) return null;
  const [oldest] = recent;
  if (oldest === undefined) throw new Error('Search window reported a full count without rows');
  const releaseInstant = Date.parse(oldest.happenedAt) + SEARCH_RATE_WINDOW_MS;
  return Math.max(1, Math.ceil((releaseInstant - clock.now()) / MILLISECONDS_PER_SECOND));
}
