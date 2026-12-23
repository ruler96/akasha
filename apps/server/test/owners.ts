import { systemClock } from '@akasha/core';
import { env } from 'cloudflare:test';
import { instantOf } from '../src/time';
import { SoftwareAuthenticator } from './software-authenticator';

export type TestOwner = { ownerId: string; authenticator: SoftwareAuthenticator };

const TEST_DISPLAY_NAME = 'Test owner';
const INITIAL_COUNTER = 0;
const TRANSPORTS = JSON.stringify(['internal']);
let primary: TestOwner | null = null;

export async function createOwner(): Promise<TestOwner> {
  const ownerId = crypto.randomUUID();
  const authenticator = await SoftwareAuthenticator.create({ ownerId });
  const at = instantOf({ clock: systemClock });
  await env.DIRECTORY.batch([
    env.DIRECTORY.prepare('INSERT INTO owners (id, display_name, created_at) VALUES (?, ?, ?)').bind(ownerId, TEST_DISPLAY_NAME, at),
    env.DIRECTORY.prepare(
      'INSERT INTO passkeys (credential_id, owner_id, public_key, counter, transports, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).bind(authenticator.credentialIdText, ownerId, authenticator.publicKeyCose, INITIAL_COUNTER, TRANSPORTS, at),
  ]);
  return { ownerId, authenticator };
}

export async function suspendOwner({ owner }: { owner: TestOwner }): Promise<void> {
  await env.DIRECTORY.prepare('UPDATE owners SET suspended_at = ? WHERE id = ?')
    .bind(instantOf({ clock: systemClock }), owner.ownerId)
    .run();
}

export async function removeOwnerRow({ owner }: { owner: TestOwner }): Promise<void> {
  await env.DIRECTORY.batch([
    env.DIRECTORY.prepare('DELETE FROM passkeys WHERE owner_id = ?').bind(owner.ownerId),
    env.DIRECTORY.prepare('DELETE FROM owners WHERE id = ?').bind(owner.ownerId),
  ]);
}

export function setPrimaryOwner({ owner }: { owner: TestOwner }): void {
  primary = owner;
}

export function primaryOwner(): TestOwner {
  if (primary === null) throw new Error('No primary owner: the test setup did not run');
  return primary;
}
