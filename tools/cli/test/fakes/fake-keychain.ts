import type { Keychain, StoredCredentials } from '../../src/types/keychain.types';

export type FakeKeychain = Keychain & { items: Map<string, StoredCredentials>; events: string[] };

export function createFakeKeychain({ failWrites = false }: { failWrites?: boolean } = {}): FakeKeychain {
  const items = new Map<string, StoredCredentials>();
  const events: string[] = [];
  return {
    isAvailable: true,
    items,
    events,
    async read({ host }) {
      const stored = items.get(host);
      return stored === undefined ? null : stored;
    },
    async write({ host, credentials }) {
      if (failWrites) throw new Error('Keychain write failed with status 1');
      events.push(`write:${credentials.refreshToken}`);
      items.set(host, credentials);
    },
    async remove({ host }) {
      events.push('remove');
      items.delete(host);
    },
  };
}
