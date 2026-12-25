import { describe, expect, it } from 'vitest';
import { OPERATOR_ROUTE } from '../src/constants';
import { HttpHeader, OwnerDeletionMode } from '../src/enums';
import { failureMessageOf } from '../scripts/arguments';
import {
  OPERATOR_TOKEN_VARIABLE,
  operatorBodyOf,
  operatorTokenOf,
  ownerDeletionTextOf,
  parseOwnerDeletionArguments,
} from '../scripts/delete-owner-command';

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
    expect(() => operatorTokenOf({ value: null })).toThrow('AKASHA_OPERATOR_TOKEN is required');
    expect(() => operatorTokenOf({ value: '' })).toThrow('AKASHA_OPERATOR_TOKEN is required');
  });
});

describe('owner deletion request', () => {
  const LOCAL_CONFIGURATION = '[vars]\nPUBLIC_ORIGIN = "http://localhost:8787"\n';
  const OPERATOR_TOKEN = 'operator-secret';

  function environmentWithToken() {
    return { valueOf: ({ name }: { name: string }) => (name === OPERATOR_TOKEN_VARIABLE ? OPERATOR_TOKEN : null) };
  }

  it('posts the deletion to the operator route with the operator token and returns the reply', async () => {
    const requests: { url: string; init: RequestInit | undefined }[] = [];
    const text = await ownerDeletionTextOf({
      args: ['--owner', OWNER_ID, '--confirm', DISPLAY_NAME],
      httpFetch: async (url, init) => {
        requests.push({ url: String(url), init });
        return new Response('deleted', { status: 200 });
      },
      environment: environmentWithToken(),
      serverConfiguration: { readText: () => LOCAL_CONFIGURATION },
    });
    expect(text).toBe('deleted');
    expect(requests).toEqual([
      {
        url: `http://localhost:8787${OPERATOR_ROUTE}`,
        init: expect.objectContaining({ headers: expect.objectContaining({ [HttpHeader.Authorization]: `Bearer ${OPERATOR_TOKEN}` }) }),
      },
    ]);
  });

  it('refuses with the server status and reply when the deletion is not accepted', async () => {
    await expect(
      ownerDeletionTextOf({
        args: ['--owner', OWNER_ID, '--confirm', DISPLAY_NAME],
        httpFetch: async () => new Response('not yours', { status: 403 }),
        environment: environmentWithToken(),
        serverConfiguration: { readText: () => LOCAL_CONFIGURATION },
      }),
    ).rejects.toThrow('Owner deletion refused with status 403: not yours');
  });

  it('uses the error message when there is one and the fallback otherwise', () => {
    expect(failureMessageOf({ error: new Error('boom'), fallback: 'fallback' })).toBe('boom');
    expect(failureMessageOf({ error: 'not an error', fallback: 'fallback' })).toBe('fallback');
  });
});
