import type { Fetcher } from '@akasha/client';
import { describe, expect, it } from 'vitest';
import { observabilityOf } from './observability-adapter';

describe('observability dump', () => {
  it('queries the spans and logs tables of the local observability API and joins the answers', async () => {
    const requests: { url: string; sql: string }[] = [];
    const fetcher: Fetcher = async (input, init) => {
      const sql = JSON.parse(String(init?.body)).sql;
      requests.push({ url: String(input), sql });
      return new Response(`rows for ${sql}`);
    };
    const dump = await observabilityOf({ origin: 'http://127.0.0.1:8790', fetcher }).dump();
    expect(requests.map((request) => request.sql).sort()).toEqual(['SELECT * FROM logs', 'SELECT * FROM spans']);
    expect(new Set(requests.map((request) => request.url))).toEqual(
      new Set(['http://127.0.0.1:8790/cdn-cgi/local/explorer/api/local/observability/query']),
    );
    expect(dump).toContain('SELECT * FROM spans\nrows for SELECT * FROM spans');
    expect(dump).toContain('SELECT * FROM logs\nrows for SELECT * FROM logs');
  });
});
