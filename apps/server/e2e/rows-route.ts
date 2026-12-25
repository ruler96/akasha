import type { SqlParameter } from '@akasha/core';
import type { RowsBrain } from '../src/types/rows-route.types';

const ROWS_ROUTE = '/e2e/rows';

type RowsRequest = { ownerId: string; sql: string; params: SqlParameter[] };

export async function routedResponseOf({
  request,
  env,
  context,
  fallback,
  brainOf,
}: {
  request: Request;
  env: Cloudflare.Env;
  context: ExecutionContext;
  fallback: (input: { request: Request; env: Cloudflare.Env; context: ExecutionContext }) => Promise<Response>;
  brainOf: (input: { env: Cloudflare.Env; ownerId: string }) => RowsBrain;
}): Promise<Response> {
  if (new URL(request.url).pathname !== ROWS_ROUTE) return fallback({ request, env, context });
  const { ownerId, sql, params } = await request.json<RowsRequest>();
  return Response.json(await brainOf({ env, ownerId }).rows({ sql, params }));
}
