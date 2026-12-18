import { describe, expect, it } from 'vitest';
import { OwnerDeletionMode } from '../src/enums';
import { operatorBodyOf, operatorTokenOf, parseOwnerDeletionArguments } from '../scripts/delete-owner-command';

const OWNER_ID = '0b9c4a8e-7f3d-4c52-9a1e-6d2f8b3c5e71';
const DISPLAY_NAME = 'Maria Test';

describe('owner deletion arguments', () => {
  it('reads the owner, the confirmation and the remote flag', () => {
    expect(parseOwnerDeletionArguments({ args: ['--owner', OWNER_ID, '--confirm', DISPLAY_NAME, '--remote'] })).toEqual({
      ownerId: OWNER_ID,
      confirmation: DISPLAY_NAME,
      mode: OwnerDeletionMode.Delete,
      isRemote: true,
    });
  });

  it('plans instead of deleting with --dry-run', () => {
    expect(parseOwnerDeletionArguments({ args: ['--owner', OWNER_ID, '--confirm', DISPLAY_NAME, '--dry-run'] })).toMatchObject({
      mode: OwnerDeletionMode.Plan,
      isRemote: false,
    });
  });

  it('accepts the separator that pnpm passes through', () => {
    expect(parseOwnerDeletionArguments({ args: ['--', '--owner', OWNER_ID, '--confirm', DISPLAY_NAME] }).ownerId).toBe(OWNER_ID);
  });

  it('refuses without an owner id', () => {
    expect(() => parseOwnerDeletionArguments({ args: ['--confirm', DISPLAY_NAME] })).toThrow('--owner is required');
  });

  it('refuses an owner id that is not a uuid', () => {
    expect(() => parseOwnerDeletionArguments({ args: ['--owner', 'maria', '--confirm', DISPLAY_NAME] })).toThrow(
      '--owner must be an owner id (uuid)',
    );
  });

  it('refuses without a confirmation', () => {
    expect(() => parseOwnerDeletionArguments({ args: ['--owner', OWNER_ID] })).toThrow('--confirm is required');
  });

  it('refuses a blank confirmation', () => {
    expect(() => parseOwnerDeletionArguments({ args: ['--owner', OWNER_ID, '--confirm', '   '] })).toThrow('--confirm is required');
  });

  it('refuses an unknown argument', () => {
    expect(() => parseOwnerDeletionArguments({ args: ['--owner', OWNER_ID, '--confirm', DISPLAY_NAME, '--force'] })).toThrow(
      'Unknown arguments: --force',
    );
  });
});

describe('owner deletion request', () => {
  it('sends the owner, the mode and the confirmation as JSON', () => {
    expect(JSON.parse(operatorBodyOf({ ownerId: OWNER_ID, confirmation: DISPLAY_NAME, mode: OwnerDeletionMode.Plan }))).toEqual({
      ownerId: OWNER_ID,
      mode: OwnerDeletionMode.Plan,
      confirmation: DISPLAY_NAME,
    });
  });

  it('reads the operator token from its environment value and refuses an empty one', () => {
    expect(operatorTokenOf({ value: 'secret-token' })).toBe('secret-token');
    expect(() => operatorTokenOf({ value: undefined })).toThrow('AKASHA_OPERATOR_TOKEN is required');
    expect(() => operatorTokenOf({ value: '' })).toThrow('AKASHA_OPERATOR_TOKEN is required');
  });
});
