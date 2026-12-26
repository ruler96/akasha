import type { SqlParameter } from '@akasha/store-sqlite';
import type { RowsRequest } from './types/rows-route.types';
import type { RowsBrain } from './rows-brain-port';

const ROWS_ROUTE = '/e2e/rows';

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
