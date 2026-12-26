import { describe, expect, it } from 'vitest';
import { CommandOutcomeKind } from '@akasha/core';
import type { CommandResult, CommandRunner } from '@akasha/core';
import type { StoredCredentials } from '@akasha/core';
import { createKeychain, createMacosKeychain } from './keychain';

const CREDENTIALS: StoredCredentials = { url: 'https://akasha.example', clientId: 'client-1', refreshToken: 'secret-refresh-token' };
const HOST = 'akasha.example';
const KEYCHAIN_ITEM_MISSING_EXIT_CODE = 44;

type Invocation = { program: string; args: string[]; input: string | null };

function recordingRunner({ result }: { result: CommandResult }): { runner: CommandRunner; invocations: Invocation[] } {
  const invocations: Invocation[] = [];
  const runner: CommandRunner = async (invocation) => {
    invocations.push(invocation);
    return result;
  };
  return { runner, invocations };
}

describe('macOS keychain adapter', () => {
  it('writes through the standard input of security -i and never puts the token in the arguments', async () => {
    const { runner, invocations } = recordingRunner({
      result: { kind: CommandOutcomeKind.Completed, status: 0, output: '', errorOutput: '' },
    });
    await createMacosKeychain({ runner }).write({ host: HOST, credentials: CREDENTIALS });
    const [invocation] = invocations;
    const secretHexadecimal = Buffer.from(JSON.stringify(CREDENTIALS)).toString('hex');
    expect(invocation?.program).toBe('/usr/bin/security');
    expect(invocation?.args).toEqual(['-i']);
    expect(invocation?.input).toBe(`add-generic-password -s akasha -a ${HOST} -U -X ${secretHexadecimal}\n`);
    expect(invocation?.args.join(' ')).not.toContain(CREDENTIALS.refreshToken);
    expect(secretHexadecimal).not.toContain(CREDENTIALS.refreshToken);
  });

  it('stops when the keychain refuses the write', async () => {
    const { runner } = recordingRunner({ result: { kind: CommandOutcomeKind.Completed, status: 2, output: '', errorOutput: '' } });
    await expect(createMacosKeychain({ runner }).write({ host: HOST, credentials: CREDENTIALS })).rejects.toThrow(
      'Keychain write failed with status 2',
    );
  });

  it('reads the item with find-generic-password and parses it', async () => {
    const { runner, invocations } = recordingRunner({
      result: { kind: CommandOutcomeKind.Completed, status: 0, output: `${JSON.stringify(CREDENTIALS)}\n`, errorOutput: '' },
    });
    expect(await createMacosKeychain({ runner }).read({ host: HOST })).toEqual(CREDENTIALS);
    expect(invocations[0]?.args).toEqual(['find-generic-password', '-s', 'akasha', '-a', HOST, '-w']);
    expect(invocations[0]?.input).toBeNull();
  });

  it('reads null when there is no item', async () => {
    const { runner } = recordingRunner({
      result: { kind: CommandOutcomeKind.Completed, status: KEYCHAIN_ITEM_MISSING_EXIT_CODE, output: '', errorOutput: '' },
    });
    expect(await createMacosKeychain({ runner }).read({ host: HOST })).toBeNull();
  });

  it('deletes the item and treats a missing item as already deleted', async () => {
    const found = recordingRunner({ result: { kind: CommandOutcomeKind.Completed, status: 0, output: '', errorOutput: '' } });
    await createMacosKeychain({ runner: found.runner }).remove({ host: HOST });
    expect(found.invocations[0]?.args).toEqual(['delete-generic-password', '-s', 'akasha', '-a', HOST]);
    const missing = recordingRunner({
      result: { kind: CommandOutcomeKind.Completed, status: KEYCHAIN_ITEM_MISSING_EXIT_CODE, output: '', errorOutput: '' },
    });
    await expect(createMacosKeychain({ runner: missing.runner }).remove({ host: HOST })).resolves.toBeUndefined();
  });

  it('keeps the item under the given service name', async () => {
    const { runner, invocations } = recordingRunner({
      result: { kind: CommandOutcomeKind.Completed, status: KEYCHAIN_ITEM_MISSING_EXIT_CODE, output: '', errorOutput: '' },
    });
    const keychain = createKeychain({ platform: 'darwin', runner, service: 'akasha-test' });
    await keychain.read({ host: HOST });
    expect(invocations[0]?.args).toEqual(['find-generic-password', '-s', 'akasha-test', '-a', HOST, '-w']);
  });

  it('refuses to read or store outside macOS and points at AKASHA_TOKEN', async () => {
    const { runner, invocations } = recordingRunner({
      result: { kind: CommandOutcomeKind.Completed, status: 0, output: '', errorOutput: '' },
    });
    const keychain = createKeychain({ platform: 'linux', runner });
    expect(keychain.isAvailable).toBe(false);
    await expect(keychain.read({ host: HOST })).rejects.toThrow('AKASHA_TOKEN');
    await expect(keychain.write({ host: HOST, credentials: CREDENTIALS })).rejects.toThrow('AKASHA_TOKEN');
    expect(invocations).toEqual([]);
  });
});
