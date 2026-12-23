import { describe, expect, it } from 'vitest';
import { INVITE_TTL_SECONDS, MILLISECONDS_PER_SECOND, OWNER_INVITE_TTL_SECONDS } from '../src/constants';
import { INVITE_TOKEN_PATTERN, generateInviteToken, hashInviteToken } from '../src/invite-token';
import { inviteLink, inviteStatement, parseInviteArguments, publicOriginOf, wranglerExecuteArguments } from '../scripts/invite-command';
import { testRandom } from './system-random';

const OWNER_ID = '0b9c4a8e-7f3d-4c52-9a1e-6d2f8b3c5e71';
const CREATED_AT = new Date('2026-12-16T12:00:00.000Z');
const CONFIGURATION = `name = "akasha-local"

[vars]
PUBLIC_ORIGIN = "http://localhost:8787"
JEV_LANGUAGE = "pt-BR"

[env.production]
name = "akasha"

[env.production.vars]
PUBLIC_ORIGIN = "https://akasha.example.com"
`;

describe('invite token', () => {
  it('is 32 random bytes in base64url and different every time', () => {
    const first = generateInviteToken({ random: testRandom });
    expect(first).toMatch(INVITE_TOKEN_PATTERN);
    expect(generateInviteToken({ random: testRandom })).not.toBe(first);
  });

  it('is stored as the SHA-256 hex digest of the token', async () => {
    expect(await hashInviteToken({ token: 'abc' })).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('invite command arguments', () => {
  it('reads label, owner and remote, ignoring a leading separator', () => {
    expect(parseInviteArguments({ args: ['--', '--label', 'Mom', '--owner', OWNER_ID, '--remote'] })).toEqual({
      label: 'Mom',
      ownerId: OWNER_ID,
      isRemote: true,
      persistTo: null,
    });
    expect(parseInviteArguments({ args: ['--label', 'Dad'] })).toEqual({ label: 'Dad', ownerId: null, isRemote: false, persistTo: null });
  });

  it('reads the persistence directory of the local database when given', () => {
    expect(parseInviteArguments({ args: ['--label', 'Dad', '--persist-to', '/scratch/state'] }).persistTo).toBe('/scratch/state');
  });

  it('refuses a missing or empty label, an unknown flag, a bad owner id and a long or control-character label', () => {
    expect(() => parseInviteArguments({ args: [] })).toThrow('--label is required');
    expect(() => parseInviteArguments({ args: ['--label', '  '] })).toThrow('--label is required');
    expect(() => parseInviteArguments({ args: ['--label', 'Mom', '--unknown'] })).toThrow('Unknown arguments');
    expect(() => parseInviteArguments({ args: ['--label', 'Mom', '--owner', 'not-a-uuid'] })).toThrow('owner id');
    expect(() => parseInviteArguments({ args: ['--label', 'x'.repeat(200)] })).toThrow('at most');
    expect(() => parseInviteArguments({ args: ['--label', 'line\nbreak'] })).toThrow('control characters');
    expect(() => parseInviteArguments({ args: ['--label'] })).toThrow('needs a value');
  });
});

describe('invite statement', () => {
  it('inserts the hash with a seven-day expiry and escapes quotes in the label', () => {
    const statement = inviteStatement({ tokenHash: 'abc123', label: "O'Brien", ownerId: null, createdAt: CREATED_AT });
    const expiresAt = new Date(CREATED_AT.getTime() + INVITE_TTL_SECONDS * MILLISECONDS_PER_SECOND).toISOString();
    expect(statement).toBe(
      `INSERT INTO invites (token_hash, label, owner_id, created_at, expires_at) VALUES ('abc123', 'O''Brien', NULL, '2026-12-16T12:00:00.000Z', '${expiresAt}')`,
    );
    expect(expiresAt).toBe('2026-12-23T12:00:00.000Z');
  });

  it('expires a re-enroll invite after fifteen minutes and a normal one after seven days', () => {
    const reEnroll = inviteStatement({ tokenHash: 'abc123', label: 'Mom', ownerId: OWNER_ID, createdAt: CREATED_AT });
    const normal = inviteStatement({ tokenHash: 'abc123', label: 'Mom', ownerId: null, createdAt: CREATED_AT });
    expect(OWNER_INVITE_TTL_SECONDS).toBe(15 * 60);
    expect(reEnroll.endsWith(`'2026-12-16T12:15:00.000Z')`)).toBe(true);
    expect(normal.endsWith(`'2026-12-23T12:00:00.000Z')`)).toBe(true);
  });

  it('carries the owner id of a re-enroll invite', () => {
    const statement = inviteStatement({ tokenHash: 'abc123', label: 'Mom', ownerId: OWNER_ID, createdAt: CREATED_AT });
    expect(statement).toContain(`'${OWNER_ID}'`);
  });

  it('never contains the token, only what the caller passes as the hash', async () => {
    const token = generateInviteToken({ random: testRandom });
    const statement = inviteStatement({ tokenHash: await hashInviteToken({ token }), label: 'Mom', ownerId: null, createdAt: CREATED_AT });
    expect(statement).not.toContain(token);
  });
});

describe('invite wrangler call and link', () => {
  it('targets the local database by default and production with --remote', () => {
    expect(wranglerExecuteArguments({ statement: 'SELECT 1', isRemote: false })).toEqual([
      'exec',
      'wrangler',
      'd1',
      'execute',
      'DIRECTORY',
      '--local',
      '--command',
      'SELECT 1',
    ]);
    expect(wranglerExecuteArguments({ statement: 'SELECT 1', isRemote: true })).toEqual([
      'exec',
      'wrangler',
      'd1',
      'execute',
      'DIRECTORY',
      '--remote',
      '--env',
      'production',
      '--command',
      'SELECT 1',
    ]);
  });

  it('passes the persistence directory to the local database when given', () => {
    expect(wranglerExecuteArguments({ statement: 'SELECT 1', isRemote: false, persistTo: '/scratch/state' })).toEqual([
      'exec',
      'wrangler',
      'd1',
      'execute',
      'DIRECTORY',
      '--local',
      '--persist-to',
      '/scratch/state',
      '--command',
      'SELECT 1',
    ]);
  });

  it('reads the public origin of the chosen environment and builds the link', () => {
    expect(publicOriginOf({ configuration: CONFIGURATION, isRemote: false })).toBe('http://localhost:8787');
    expect(publicOriginOf({ configuration: CONFIGURATION, isRemote: true })).toBe('https://akasha.example.com');
    expect(() => publicOriginOf({ configuration: 'name = "x"', isRemote: true })).toThrow('PUBLIC_ORIGIN not found');
    expect(inviteLink({ origin: 'https://akasha.example.com', token: 'tok' })).toBe('https://akasha.example.com/invite/tok');
  });
});
