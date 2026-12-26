import type { Random, RecordDigestPort } from '@akasha/core';
import { INVITE_TOKEN_BYTES } from './constants';
import { base64UrlOf } from './base64-url';

export const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function generateInviteToken({ random }: { random: Random }): string {
  return base64UrlOf({ bytes: random.bytes({ length: INVITE_TOKEN_BYTES }) });
}

export function hashInviteToken({ token, digest }: { token: string; digest: RecordDigestPort }): Promise<string> {
  return digest.digestOf({ text: token });
}
