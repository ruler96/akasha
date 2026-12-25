import {
  INVITE_LABEL_MAX_LENGTH,
  INVITE_ROUTE_PREFIX,
  INVITE_TTL_SECONDS,
  MILLISECONDS_PER_SECOND,
  OWNER_INVITE_TTL_SECONDS,
} from '../src/constants';
import type { Clock, Random, RecordDigestPort } from '@akasha/core';
import { generateInviteToken, hashInviteToken } from '../src/invite-token';
import { argumentsAfterSeparator, OWNER_ID_PATTERN, unknownArgumentsOf, valueAfter } from './arguments';
import type { ServerConfiguration, ServerDatabase } from './script-ports';

const LABEL_FLAG = '--label';
const OWNER_FLAG = '--owner';
const REMOTE_FLAG = '--remote';
const PERSIST_TO_FLAG = '--persist-to';
const VALUE_FLAGS = [LABEL_FLAG, OWNER_FLAG, PERSIST_TO_FLAG];
const CONTROL_CHARACTERS = /\p{Cc}/u;
const LOCAL_ORIGIN_PATTERN = /^\[vars\][^[]*?PUBLIC_ORIGIN\s*=\s*"([^"]+)"/m;
const PRODUCTION_ORIGIN_PATTERN = /^\[env\.production\.vars\][^[]*?PUBLIC_ORIGIN\s*=\s*"([^"]+)"/m;
const ORIGIN_CAPTURE_INDEX = 1;

export type InviteArguments = { label: string; ownerId: string | null; isRemote: boolean; persistTo: string | null };

export type InviteRecordInput = { tokenHash: string; label: string; ownerId: string | null; createdAt: Date };

function sqlLiteral({ value }: { value: string | null }): string {
  if (value === null) return 'NULL';
  return `'${value.replaceAll("'", "''")}'`;
}

export function parseInviteArguments({ args }: { args: string[] }): InviteArguments {
  const cleaned = argumentsAfterSeparator({ args });
  const unknown = unknownArgumentsOf({ args: cleaned, valueFlags: VALUE_FLAGS, switchFlags: [REMOTE_FLAG] });
  if (unknown.length > 0) throw new Error(`Unknown arguments: ${unknown.join(' ')}`);
  const label = valueAfter({ args: cleaned, flag: LABEL_FLAG });
  if (label === null || label.trim() === '') throw new Error(`${LABEL_FLAG} is required`);
  const hasInvalidLabel = label.length > INVITE_LABEL_MAX_LENGTH || CONTROL_CHARACTERS.test(label);
  if (hasInvalidLabel) throw new Error(`${LABEL_FLAG} must be at most ${INVITE_LABEL_MAX_LENGTH} characters without control characters`);
  const ownerId = valueAfter({ args: cleaned, flag: OWNER_FLAG });
  if (ownerId !== null && !OWNER_ID_PATTERN.test(ownerId)) throw new Error(`${OWNER_FLAG} must be an owner id (uuid)`);
  const persistTo = valueAfter({ args: cleaned, flag: PERSIST_TO_FLAG });
  return { label: label.trim(), ownerId, isRemote: cleaned.includes(REMOTE_FLAG), persistTo };
}

export function inviteStatement({ tokenHash, label, ownerId, createdAt }: InviteRecordInput): string {
  const ttlSeconds = ownerId === null ? INVITE_TTL_SECONDS : OWNER_INVITE_TTL_SECONDS;
  const expiresAt = new Date(createdAt.getTime() + ttlSeconds * MILLISECONDS_PER_SECOND);
  const values = [tokenHash, label, ownerId, createdAt.toISOString(), expiresAt.toISOString()].map((value) => sqlLiteral({ value }));
  return `INSERT INTO invites (token_hash, label, owner_id, created_at, expires_at) VALUES (${values.join(', ')})`;
}

export function publicOriginOf({ configuration, isRemote }: { configuration: string; isRemote: boolean }): string {
  const pattern = isRemote ? PRODUCTION_ORIGIN_PATTERN : LOCAL_ORIGIN_PATTERN;
  const origin = pattern.exec(configuration)?.[ORIGIN_CAPTURE_INDEX];
  if (origin === undefined) throw new Error('PUBLIC_ORIGIN not found in the server configuration');
  return origin;
}

export function inviteLink({ origin, token }: { origin: string; token: string }): string {
  return `${origin}${INVITE_ROUTE_PREFIX}${token}`;
}

export async function createInviteLinkOf({
  args,
  configuration,
  database,
  random,
  clock,
  digest,
}: {
  args: string[];
  configuration: ServerConfiguration;
  database: ServerDatabase;
  random: Random;
  clock: Clock;
  digest: RecordDigestPort;
}): Promise<string> {
  const { label, ownerId, isRemote, persistTo } = parseInviteArguments({ args });
  const origin = publicOriginOf({ configuration: configuration.readText(), isRemote });
  const token = generateInviteToken({ random });
  const statement = inviteStatement({
    tokenHash: await hashInviteToken({ token, digest }),
    label,
    ownerId,
    createdAt: new Date(clock.now()),
  });
  database.execute({ statement, isRemote, persistTo });
  return inviteLink({ origin, token });
}
