import type { SqlParameter } from '@akasha/core';

const ROWS_ROUTE = '/e2e/rows';

type RowsRequest = { ownerId: string; sql: string; params: SqlParameter[] };

export type RowsBrain = { rows: (input: { sql: string; params: SqlParameter[] }) => Promise<Record<string, unknown>[]> };

export async function routedResponseOf<Env extends Cloudflare.Env>({
  request,
  env,
  context,
  fallback,
  brainOf,
}: {
  request: Request;
  env: Env;
  context: ExecutionContext;
  fallback: (input: { request: Request; env: Env; context: ExecutionContext }) => Promise<Response>;
  brainOf: (input: { env: Env; ownerId: string }) => RowsBrain;
}): Promise<Response> {
  if (new URL(request.url).pathname !== ROWS_ROUTE) return fallback({ request, env, context });
  const { ownerId, sql, params } = await request.json<RowsRequest>();
  return Response.json(await brainOf({ env, ownerId }).rows({ sql, params }));
}
