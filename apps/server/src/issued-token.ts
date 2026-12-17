import { HttpHeader } from './enums';

export type IssuedTokenParts = { ownerId: string; grantId: string };

export const TOKEN_PART_SEPARATOR = ':';
const TOKEN_PART_COUNT = 3;
const BEARER_PREFIX = 'Bearer ';

export function issuedTokenPartsOf({ token }: { token: string }): IssuedTokenParts | null {
  const parts = token.split(TOKEN_PART_SEPARATOR);
  const [ownerId, grantId] = parts;
  if (parts.length !== TOKEN_PART_COUNT || ownerId === undefined || grantId === undefined) return null;
  return { ownerId, grantId };
}

export function bearerTokenOf({ request }: { request: Request }): string | null {
  const header = request.headers.get(HttpHeader.Authorization);
  if (header === null || !header.startsWith(BEARER_PREFIX)) return null;
  return header.slice(BEARER_PREFIX.length);
}
