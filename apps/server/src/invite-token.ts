import type { Random } from '@akasha/core';
import { INVITE_TOKEN_BYTES } from './constants';
import { sha256Hex } from './sha256-hex';
import { base64UrlOf } from './base64-url';

export const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function generateInviteToken({ random }: { random: Random }): string {
  return base64UrlOf({ bytes: random.bytes({ length: INVITE_TOKEN_BYTES }) });
}

export function hashInviteToken({ token }: { token: string }): Promise<string> {
  return sha256Hex({ text: token });
}
