import { OPERATOR_ROUTE } from '../src/constants';
import { HttpHeader, OwnerDeletionMode } from '../src/enums';
import type { Fetcher } from '@akasha/client';
import type { Environment } from '@akasha/core';
import { argumentsAfterSeparator, OWNER_ID_PATTERN, unknownArgumentsOf, valueAfter } from './arguments';
import { publicOriginOf } from './invite-command';
import type { ServerConfiguration } from './script-ports';

const OWNER_FLAG = '--owner';
const CONFIRM_FLAG = '--confirm';
const DRY_RUN_FLAG = '--dry-run';
const REMOTE_FLAG = '--remote';
const VALUE_FLAGS = [OWNER_FLAG, CONFIRM_FLAG];
const SWITCH_FLAGS = [DRY_RUN_FLAG, REMOTE_FLAG];

export const OPERATOR_TOKEN_VARIABLE = 'AKASHA_OPERATOR_TOKEN';

export type OwnerDeletionArguments = { ownerId: string; confirmation: string; mode: OwnerDeletionMode; isRemote: boolean };

export function parseOwnerDeletionArguments({ args }: { args: string[] }): OwnerDeletionArguments {
  const cleaned = argumentsAfterSeparator({ args });
  const unknown = unknownArgumentsOf({ args: cleaned, valueFlags: VALUE_FLAGS, switchFlags: SWITCH_FLAGS });
  if (unknown.length > 0) throw new Error(`Unknown arguments: ${unknown.join(' ')}`);
  const ownerId = valueAfter({ args: cleaned, flag: OWNER_FLAG });
  if (ownerId === null) throw new Error(`${OWNER_FLAG} is required`);
  if (!OWNER_ID_PATTERN.test(ownerId)) throw new Error(`${OWNER_FLAG} must be an owner id (uuid)`);
  const confirmation = valueAfter({ args: cleaned, flag: CONFIRM_FLAG });
  if (confirmation === null || confirmation.trim() === '') throw new Error(`${CONFIRM_FLAG} is required`);
  return {
    ownerId,
    confirmation,
    mode: cleaned.includes(DRY_RUN_FLAG) ? OwnerDeletionMode.Plan : OwnerDeletionMode.Delete,
    isRemote: cleaned.includes(REMOTE_FLAG),
  };
}

export function operatorBodyOf({
  ownerId,
  confirmation,
  mode,
}: {
  ownerId: string;
  confirmation: string;
  mode: OwnerDeletionMode;
}): string {
  return JSON.stringify({ ownerId, mode, confirmation });
}

export function operatorTokenOf({ value }: { value: string | null }): string {
  if (value === null || value === '') throw new Error(`${OPERATOR_TOKEN_VARIABLE} is required`);
  return value;
}

export async function ownerDeletionTextOf({
  args,
  httpFetch,
  environment,
  serverConfiguration,
}: {
  args: string[];
  httpFetch: Fetcher;
  environment: Environment;
  serverConfiguration: ServerConfiguration;
}): Promise<string> {
  const { ownerId, confirmation, mode, isRemote } = parseOwnerDeletionArguments({ args });
  const origin = publicOriginOf({ configuration: serverConfiguration.readText(), isRemote });
  const operatorToken = operatorTokenOf({ value: environment.valueOf({ name: OPERATOR_TOKEN_VARIABLE }) });
  const response = await httpFetch(`${origin}${OPERATOR_ROUTE}`, {
    method: 'POST',
    headers: { [HttpHeader.Authorization]: `Bearer ${operatorToken}`, [HttpHeader.ContentType]: 'application/json' },
    body: operatorBodyOf({ ownerId, confirmation, mode }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Owner deletion refused with status ${response.status}: ${text}`);
  return text;
}
