import { describe, expect, it } from 'vitest';
import { createFakeKeychain } from '../test/fakes/fake-keychain';
import { createFakeSecurityCli } from '../test/fakes/fake-security-cli';
import { createMacosKeychain } from './keychain';
import type { Keychain, StoredCredentials } from './types/keychain.types';

const HOST = 'api.example.test';
const CREDENTIALS: StoredCredentials = { url: 'https://api.example.test', clientId: 'client-1', refreshToken: 'refresh-1' };
const ROTATED: StoredCredentials = { ...CREDENTIALS, refreshToken: 'refresh-2' };

function describeKeychainContract({ name, createKeychain }: { name: string; createKeychain: () => Keychain }): void {
  describe(`${name} honours the Keychain contract`, () => {
    it('reads null when nothing is stored for the host', async () => {
      expect(await createKeychain().read({ host: HOST })).toBeNull();
    });

    it('reads back what was written for the host', async () => {
      const keychain = createKeychain();
      await keychain.write({ host: HOST, credentials: CREDENTIALS });
      expect(await keychain.read({ host: HOST })).toEqual(CREDENTIALS);
    });

    it('replaces the stored credentials on a second write', async () => {
      const keychain = createKeychain();
      await keychain.write({ host: HOST, credentials: CREDENTIALS });
      await keychain.write({ host: HOST, credentials: ROTATED });
      expect(await keychain.read({ host: HOST })).toEqual(ROTATED);
    });

    it('removes the credentials and tolerates removing them twice', async () => {
      const keychain = createKeychain();
      await keychain.write({ host: HOST, credentials: CREDENTIALS });
      await keychain.remove({ host: HOST });
      expect(await keychain.read({ host: HOST })).toBeNull();
      await expect(keychain.remove({ host: HOST })).resolves.toBeUndefined();
    });
  });
}

describeKeychainContract({ name: 'createFakeKeychain', createKeychain: () => createFakeKeychain() });
describeKeychainContract({
  name: 'createMacosKeychain',
  createKeychain: () => createMacosKeychain({ runner: createFakeSecurityCli().runner }),
});

describe('createMacosKeychain against the fake security CLI', () => {
  it('stores the secret as hexadecimal data and never in the process arguments', async () => {
    const cli = createFakeSecurityCli();
    const seen: { args: string[]; input: string | null }[] = [];
    const runner: typeof cli.runner = async (invocation) => {
      seen.push({ args: invocation.args, input: invocation.input });
      return cli.runner(invocation);
    };
    await createMacosKeychain({ runner }).write({ host: HOST, credentials: CREDENTIALS });
    expect(seen.flatMap(({ args }) => args).join(' ')).not.toContain(CREDENTIALS.refreshToken);
    expect(seen.map(({ input }) => input).join('')).toContain(Buffer.from(JSON.stringify(CREDENTIALS)).toString('hex'));
  });
});
