import { z } from 'zod';
import {
  KEYCHAIN_SERVICE,
  Platform,
  SECURITY_ACCOUNT_FLAG,
  SECURITY_HEXADECIMAL_DATA_FLAG,
  SECURITY_INTERACTIVE_FLAG,
  SECURITY_ITEM_NOT_FOUND_STATUS,
  SECURITY_PRINT_PASSWORD_FLAG,
  SECURITY_PROGRAM,
  SECURITY_SERVICE_FLAG,
  SECURITY_UPDATE_FLAG,
  SecurityCommand,
} from './auth-constants';
import { completedOf } from '@akasha/media-preparer';
import type { CommandRunner } from '@akasha/media-preparer';
import { CommandFailure } from './command-failure';
import { OutputTextKey } from '@akasha/core';

const HEXADECIMAL_ENCODING = 'hex';
const SUCCESS_STATUS = 0;

export type StoredCredentials = { url: string; clientId: string; refreshToken: string };

export type Keychain = {
  isAvailable: boolean;
  read: (target: { host: string }) => Promise<StoredCredentials | null>;
  write: (target: { host: string; credentials: StoredCredentials }) => Promise<void>;
  remove: (target: { host: string }) => Promise<void>;
};

const credentialsSchema = z.object({ url: z.string(), clientId: z.string(), refreshToken: z.string() });

function itemArguments({ command, host, service }: { command: SecurityCommand; host: string; service: string }): string[] {
  return [command, SECURITY_SERVICE_FLAG, service, SECURITY_ACCOUNT_FLAG, host];
}

function assertSucceeded({ status, key }: { status: number; key: OutputTextKey }): void {
  if (status !== SUCCESS_STATUS) throw new CommandFailure({ key, values: { status } });
}

// NB ADR 0011: the secret travels through the standard input of `security -i` as hexadecimal data, so it never appears in a process argument list.
export function createMacosKeychain({ runner, service = KEYCHAIN_SERVICE }: { runner: CommandRunner; service?: string }): Keychain {
  return {
    isAvailable: true,
    async read({ host }) {
      const { status, output } = completedOf({
        program: SECURITY_PROGRAM,
        outcome: await runner({
          program: SECURITY_PROGRAM,
          args: [...itemArguments({ command: SecurityCommand.FindPassword, host, service }), SECURITY_PRINT_PASSWORD_FLAG],
          input: null,
        }),
      });
      if (status === SECURITY_ITEM_NOT_FOUND_STATUS) return null;
      assertSucceeded({ status, key: OutputTextKey.KeychainReadFailed });
      return credentialsSchema.parse(JSON.parse(output));
    },
    async write({ host, credentials }) {
      const secret = Buffer.from(JSON.stringify(credentials)).toString(HEXADECIMAL_ENCODING);
      const command = [
        ...itemArguments({ command: SecurityCommand.AddPassword, host, service }),
        SECURITY_UPDATE_FLAG,
        SECURITY_HEXADECIMAL_DATA_FLAG,
        secret,
      ].join(' ');
      const { status } = completedOf({
        program: SECURITY_PROGRAM,
        outcome: await runner({ program: SECURITY_PROGRAM, args: [SECURITY_INTERACTIVE_FLAG], input: `${command}\n` }),
      });
      assertSucceeded({ status, key: OutputTextKey.KeychainWriteFailed });
    },
    async remove({ host }) {
      const { status } = completedOf({
        program: SECURITY_PROGRAM,
        outcome: await runner({
          program: SECURITY_PROGRAM,
          args: itemArguments({ command: SecurityCommand.DeletePassword, host, service }),
          input: null,
        }),
      });
      if (status === SECURITY_ITEM_NOT_FOUND_STATUS) return;
      assertSucceeded({ status, key: OutputTextKey.KeychainDeleteFailed });
    },
  };
}

function unsupportedKeychain(): Keychain {
  const refuse = (): Promise<never> => Promise.reject(new CommandFailure({ key: OutputTextKey.KeychainUnavailable, values: {} }));
  return { isAvailable: false, read: async () => null, write: refuse, remove: refuse };
}

export function createKeychain({ platform, runner, service }: { platform: string; runner: CommandRunner; service?: string }): Keychain {
  if (platform === Platform.Macos) return createMacosKeychain({ runner, service });
  return unsupportedKeychain();
}
