import { OwnerDeletionMode } from '../src/enums';
import { argumentsAfterSeparator, OWNER_ID_PATTERN, unknownArgumentsOf, valueAfter } from './arguments';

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

export function operatorTokenOf({ value }: { value: string | undefined }): string {
  if (value === undefined || value === '') throw new Error(`${OPERATOR_TOKEN_VARIABLE} is required`);
  return value;
}
