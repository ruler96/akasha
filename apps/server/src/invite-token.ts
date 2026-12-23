import type { Random } from '@akasha/core';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { INVITE_TOKEN_BYTES } from './constants';
import { sha256Hex } from './sha256-hex';

export const INVITE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function generateInviteToken({ random }: { random: Random }): string {
  return isoBase64URL.fromBuffer(random.bytes({ length: INVITE_TOKEN_BYTES }));
}

export function hashInviteToken({ token }: { token: string }): Promise<string> {
  return sha256Hex({ text: token });
}
