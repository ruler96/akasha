import {
  INVITE_LABEL_MAX_LENGTH,
  INVITE_ROUTE_PREFIX,
  INVITE_TTL_SECONDS,
  MILLISECONDS_PER_SECOND,
  OWNER_INVITE_TTL_SECONDS,
} from '../src/constants';

const LABEL_FLAG = '--label';
const OWNER_FLAG = '--owner';
const REMOTE_FLAG = '--remote';
const ARGUMENT_SEPARATOR = '--';
const PERSIST_TO_FLAG = '--persist-to';
const VALUE_FLAGS = [LABEL_FLAG, OWNER_FLAG];
const KNOWN_FLAGS = [...VALUE_FLAGS, REMOTE_FLAG];
const OWNER_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const CONTROL_CHARACTERS = /\p{Cc}/u;
const DIRECTORY_BINDING = 'DIRECTORY';
const PRODUCTION_ENVIRONMENT = 'production';
const LOCAL_ORIGIN_PATTERN = /^\[vars\][^[]*?PUBLIC_ORIGIN\s*=\s*"([^"]+)"/m;
const PRODUCTION_ORIGIN_PATTERN = /^\[env\.production\.vars\][^[]*?PUBLIC_ORIGIN\s*=\s*"([^"]+)"/m;
const ORIGIN_CAPTURE_INDEX = 1;

export type InviteArguments = { label: string; ownerId: string | null; isRemote: boolean };

export type InviteRecordInput = { tokenHash: string; label: string; ownerId: string | null; createdAt: Date };

function valueAfter({ args, flag }: { args: string[]; flag: string }): string | null {
  const index = args.indexOf(flag);
  if (index === -1) return null;
  const value = args[index + 1];
  if (value === undefined || value.startsWith(ARGUMENT_SEPARATOR)) throw new Error(`${flag} needs a value`);
  return value;
}

function sqlLiteral({ value }: { value: string | null }): string {
  if (value === null) return 'NULL';
  return `'${value.replaceAll("'", "''")}'`;
}

function unknownArguments({ args }: { args: string[] }): string[] {
  return args.filter((argument, index) => {
    const previous = args[index - 1];
    const isFlagValue = previous !== undefined && VALUE_FLAGS.includes(previous);
    return !isFlagValue && !KNOWN_FLAGS.includes(argument);
  });
}

export function parseInviteArguments({ args }: { args: string[] }): InviteArguments {
  const cleaned = args.filter((argument, index) => !(index === 0 && argument === ARGUMENT_SEPARATOR));
  const unknown = unknownArguments({ args: cleaned });
  if (unknown.length > 0) throw new Error(`Unknown arguments: ${unknown.join(' ')}`);
  const label = valueAfter({ args: cleaned, flag: LABEL_FLAG });
  if (label === null || label.trim() === '') throw new Error(`${LABEL_FLAG} is required`);
  const hasInvalidLabel = label.length > INVITE_LABEL_MAX_LENGTH || CONTROL_CHARACTERS.test(label);
  if (hasInvalidLabel) throw new Error(`${LABEL_FLAG} must be at most ${INVITE_LABEL_MAX_LENGTH} characters without control characters`);
  const ownerId = valueAfter({ args: cleaned, flag: OWNER_FLAG });
  if (ownerId !== null && !OWNER_ID_PATTERN.test(ownerId)) throw new Error(`${OWNER_FLAG} must be an owner id (uuid)`);
  return { label: label.trim(), ownerId, isRemote: cleaned.includes(REMOTE_FLAG) };
}

export function inviteStatement({ tokenHash, label, ownerId, createdAt }: InviteRecordInput): string {
  const ttlSeconds = ownerId === null ? INVITE_TTL_SECONDS : OWNER_INVITE_TTL_SECONDS;
  const expiresAt = new Date(createdAt.getTime() + ttlSeconds * MILLISECONDS_PER_SECOND);
  const values = [tokenHash, label, ownerId, createdAt.toISOString(), expiresAt.toISOString()].map((value) => sqlLiteral({ value }));
  return `INSERT INTO invites (token_hash, label, owner_id, created_at, expires_at) VALUES (${values.join(', ')})`;
}

export function wranglerExecuteArguments({
  statement,
  isRemote,
  persistTo = null,
}: {
  statement: string;
  isRemote: boolean;
  persistTo?: string | null;
}): string[] {
  const target = isRemote ? ['--remote', '--env', PRODUCTION_ENVIRONMENT] : ['--local'];
  const persistence = persistTo === null ? [] : [PERSIST_TO_FLAG, persistTo];
  return ['exec', 'wrangler', 'd1', 'execute', DIRECTORY_BINDING, ...target, ...persistence, '--command', statement];
}

export function publicOriginOf({ configuration, isRemote }: { configuration: string; isRemote: boolean }): string {
  const pattern = isRemote ? PRODUCTION_ORIGIN_PATTERN : LOCAL_ORIGIN_PATTERN;
  const origin = pattern.exec(configuration)?.[ORIGIN_CAPTURE_INDEX];
  if (origin === undefined) throw new Error('PUBLIC_ORIGIN not found in wrangler.toml');
  return origin;
}

export function inviteLink({ origin, token }: { origin: string; token: string }): string {
  return `${origin}${INVITE_ROUTE_PREFIX}${token}`;
}
