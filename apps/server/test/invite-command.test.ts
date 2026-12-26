import { fakeRecordDigest } from './fake-record-digest';
import { describe, expect, it } from 'vitest';
import { INVITE_ROUTE_PREFIX, INVITE_TTL_SECONDS, MILLISECONDS_PER_SECOND, OWNER_INVITE_TTL_SECONDS } from '../src/constants';
import { INVITE_TOKEN_PATTERN, generateInviteToken, hashInviteToken } from '../src/invite-token';
import type { InviteRecord } from '@akasha/core';
import { createInviteLinkOf, inviteLink, parseInviteArguments, publicOriginOf } from '../scripts/invite-command';
import { testRandom } from './system-random';

const OWNER_ID = '0b9c4a8e-7f3d-4c52-9a1e-6d2f8b3c5e71';
const CREATED_AT = new Date('2026-12-16T12:00:00.000Z');
const CONFIGURATION = `name = "akasha-local"

[vars]
PUBLIC_ORIGIN = "http://localhost:8787"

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
    expect(await hashInviteToken({ digest: fakeRecordDigest, token: 'abc' })).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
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

async function recordsOf({ args }: { args: string[] }): Promise<{ records: InviteRecord[]; link: string }> {
  const records: InviteRecord[] = [];
  const link = await createInviteLinkOf({
    args,
    configuration: { readText: () => CONFIGURATION },
    inviteRepositoryOf: () => ({ insertInvite: async ({ invite }) => void records.push(invite) }),
    random: testRandom,
    clock: { now: () => CREATED_AT.getTime() },
    digest: fakeRecordDigest,
  });
  return { records, link };
}

describe('invite record', () => {
  it('stores the hash with a seven-day expiry and keeps the label as given', async () => {
    const { records } = await recordsOf({ args: ['--label', "O'Brien"] });
    expect(records).toEqual([
      expect.objectContaining({
        label: "O'Brien",
        ownerId: null,
        createdAt: CREATED_AT.toISOString(),
        expiresAt: '2026-12-23T12:00:00.000Z',
      }),
    ]);
    expect(new Date(CREATED_AT.getTime() + INVITE_TTL_SECONDS * MILLISECONDS_PER_SECOND).toISOString()).toBe('2026-12-23T12:00:00.000Z');
  });

  it('expires a re-enroll invite after fifteen minutes and a normal one after seven days', async () => {
    const { records: reEnroll } = await recordsOf({ args: ['--label', 'Mom', '--owner', OWNER_ID] });
    const { records: normal } = await recordsOf({ args: ['--label', 'Mom'] });
    expect(OWNER_INVITE_TTL_SECONDS).toBe(15 * 60);
    expect(reEnroll).toEqual([expect.objectContaining({ expiresAt: '2026-12-16T12:15:00.000Z' })]);
    expect(normal).toEqual([expect.objectContaining({ expiresAt: '2026-12-23T12:00:00.000Z' })]);
  });

  it('carries the owner id of a re-enroll invite', async () => {
    const { records } = await recordsOf({ args: ['--label', 'Mom', '--owner', OWNER_ID] });
    expect(records).toEqual([expect.objectContaining({ ownerId: OWNER_ID })]);
  });

  it('never stores the token, only its hash', async () => {
    const { records, link } = await recordsOf({ args: ['--label', 'Mom'] });
    const token = link.slice(link.indexOf(INVITE_ROUTE_PREFIX) + INVITE_ROUTE_PREFIX.length);
    expect(INVITE_TOKEN_PATTERN.test(token)).toBe(true);
    expect(records).toEqual([expect.objectContaining({ tokenHash: await hashInviteToken({ digest: fakeRecordDigest, token }) })]);
    expect(JSON.stringify(records)).not.toContain(token);
  });
});

describe('invite link', () => {
  it('reads the public origin of the chosen environment and builds the link', () => {
    expect(publicOriginOf({ configuration: CONFIGURATION, isRemote: false })).toBe('http://localhost:8787');
    expect(publicOriginOf({ configuration: CONFIGURATION, isRemote: true })).toBe('https://akasha.example.com');
    expect(() => publicOriginOf({ configuration: 'name = "x"', isRemote: true })).toThrow('PUBLIC_ORIGIN not found');
    expect(inviteLink({ origin: 'https://akasha.example.com', token: 'tok' })).toBe('https://akasha.example.com/invite/tok');
  });
});

describe('invite creation', () => {
  it('records the invite through the chosen target and returns its link', async () => {
    const targets: { isRemote: boolean; persistTo: string | null }[] = [];
    const records: InviteRecord[] = [];
    const link = await createInviteLinkOf({
      args: ['--label', 'Maria', '--owner', OWNER_ID],
      configuration: { readText: () => CONFIGURATION },
      inviteRepositoryOf: (target) => {
        targets.push(target);
        return { insertInvite: async ({ invite }) => void records.push(invite) };
      },
      random: testRandom,
      clock: { now: () => CREATED_AT.getTime() },
      digest: fakeRecordDigest,
    });
    expect(link.startsWith('http://localhost:8787')).toBe(true);
    expect(targets).toEqual([{ isRemote: false, persistTo: null }]);
    expect(records).toEqual([expect.objectContaining({ label: 'Maria', ownerId: OWNER_ID })]);
  });
});
