import type { Fetcher } from '@akasha/client';
import type { ObservabilityPort } from '../observability-port';

const OBSERVABILITY_QUERY_PATH = '/cdn-cgi/local/explorer/api/local/observability/query';
const OBSERVABILITY_QUERIES = ['SELECT * FROM spans', 'SELECT * FROM logs'];

export function observabilityOf({ origin, fetcher }: { origin: string; fetcher: Fetcher }): ObservabilityPort {
  return {
    dump: async () => {
      const dumps = await Promise.all(
        OBSERVABILITY_QUERIES.map(async (sql) => {
          const response = await fetcher(`${origin}${OBSERVABILITY_QUERY_PATH}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sql }),
          });
          return `${sql}\n${await response.text()}`;
        }),
      );
      return dumps.join('\n\n');
    },
  };
}
