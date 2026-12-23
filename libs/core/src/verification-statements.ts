import type { SqlStatement } from './sql-database';

export function sourceVerificationRequestedStatement({ sourceId, at }: { sourceId: string; at: string }): SqlStatement {
  return { sql: 'INSERT INTO source_verification (source_id, requested_at) VALUES (?, ?)', params: [sourceId, at] };
}

export function sourceVerifiedStatement({ sourceId, at }: { sourceId: string; at: string }): SqlStatement {
  return {
    sql: 'INSERT INTO source_verification (source_id, requested_at, verified_at) VALUES (?, ?, ?) ON CONFLICT (source_id) DO UPDATE SET verified_at = excluded.verified_at',
    params: [sourceId, at, at],
  };
}

export function verificationRateLimitMessage({ retryAfterSeconds }: { retryAfterSeconds: number }): string {
  return `Verification rate limit reached; try again in ${retryAfterSeconds} seconds`;
}

export function divergencesStatement({
  sourceId,
  divergences,
  injectionSuspected,
}: {
  sourceId: string;
  divergences: string[];
  injectionSuspected: boolean;
}): SqlStatement {
  return {
    sql: 'UPDATE sources SET divergences = ?, injection_suspected = ? WHERE id = ?',
    params: [JSON.stringify(divergences), injectionSuspected ? 1 : 0, sourceId],
  };
}

export function verifiedSourceStatements({
  sourceId,
  divergences,
  injectionSuspected,
  at,
}: {
  sourceId: string;
  divergences: string[];
  injectionSuspected: boolean;
  at: string;
}): SqlStatement[] {
  return [divergencesStatement({ sourceId, divergences, injectionSuspected }), sourceVerifiedStatement({ sourceId, at })];
}
