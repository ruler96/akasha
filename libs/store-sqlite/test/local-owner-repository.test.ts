import { describe, expect, it } from 'vitest';
import { LocaleSource } from '@akasha/core';
import type { SqlStatement } from '../src/types/sql-database.types';
import { sqlLocalOwnerRepository } from '../src/local-owner-repository';

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const PASSKEY = { credentialId: 'cred', publicKeyHex: 'abcd', createdAt: '2026-12-16T00:00:00.000Z' };
const PASSKEY_STATEMENT: SqlStatement = {
  sql: `INSERT INTO passkeys (credential_id, owner_id, public_key, counter, transports, created_at) VALUES (?, ?, X'abcd', 0, '["internal"]', ?)`,
  params: ['cred', OWNER_ID, '2026-12-16T00:00:00.000Z'],
};

function transactionsOf({ run }: { run: (statements: SqlStatement[]) => Promise<void> }) {
  return { transaction: run };
}

describe('sqlLocalOwnerRepository', () => {
  it('enrolls a new owner and its passkey in one transaction', async () => {
    const transactions: SqlStatement[][] = [];
    await sqlLocalOwnerRepository({
      database: transactionsOf({ run: async (statements) => void transactions.push(statements) }),
    }).enrollPasskey({
      enrollment: {
        ownerId: OWNER_ID,
        passkey: PASSKEY,
        newOwner: {
          displayName: 'Local owner',
          locale: 'pt-BR',
          localeSource: LocaleSource.Fallback,
          timeZone: 'America/Sao_Paulo',
          timeZoneSource: LocaleSource.Fallback,
        },
      },
    });
    expect(transactions).toEqual([
      [
        {
          sql: 'INSERT INTO owners (id, display_name, created_at, locale, locale_source, time_zone, time_zone_source) VALUES (?, ?, ?, ?, ?, ?, ?)',
          params: [OWNER_ID, 'Local owner', PASSKEY.createdAt, 'pt-BR', LocaleSource.Fallback, 'America/Sao_Paulo', LocaleSource.Fallback],
        },
        PASSKEY_STATEMENT,
      ],
    ]);
  });

  it('adds only a passkey for an existing owner', async () => {
    const transactions: SqlStatement[][] = [];
    await sqlLocalOwnerRepository({
      database: transactionsOf({ run: async (statements) => void transactions.push(statements) }),
    }).enrollPasskey({ enrollment: { ownerId: OWNER_ID, passkey: PASSKEY, newOwner: null } });
    expect(transactions).toEqual([[PASSKEY_STATEMENT]]);
  });
});
