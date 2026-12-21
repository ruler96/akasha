import { HttpHeader } from './enums';
import { publicOriginOf } from './config';

export function isSameOrigin({ request, env }: { request: Request; env: Cloudflare.Env }): boolean {
  return request.headers.get(HttpHeader.Origin) === publicOriginOf({ env });
}

export async function isRateLimited({ limiter, request }: { limiter: RateLimit; request: Request }): Promise<boolean> {
  const address = request.headers.get(HttpHeader.ClientAddress);
  if (address === null) return true;
  const { success } = await limiter.limit({ key: address });
  return !success;
}

export async function isOwnerRateLimited({ limiter, ownerId }: { limiter: RateLimit; ownerId: string }): Promise<boolean> {
  const { success } = await limiter.limit({ key: ownerId });
  return !success;
}
