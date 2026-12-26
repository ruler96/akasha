import type { LocalEnrollmentRecord, LocalOwnerRepository } from '@akasha/core';
import type { SqlDatabase } from './sql-database-port';
import type { SqlStatement } from './types/sql-database.types';

const OWNER_STATEMENT =
  'INSERT INTO owners (id, display_name, created_at, locale, locale_source, time_zone, time_zone_source) VALUES (?, ?, ?, ?, ?, ?, ?)';
const PASSKEY_TRANSPORTS = '["internal"]';
const PASSKEY_INITIAL_COUNTER = 0;

function passkeyStatementOf({ enrollment }: { enrollment: LocalEnrollmentRecord }): SqlStatement {
  const { ownerId, passkey } = enrollment;
  return {
    sql: `INSERT INTO passkeys (credential_id, owner_id, public_key, counter, transports, created_at) VALUES (?, ?, X'${passkey.publicKeyHex}', ${PASSKEY_INITIAL_COUNTER}, '${PASSKEY_TRANSPORTS}', ?)`,
    params: [passkey.credentialId, ownerId, passkey.createdAt],
  };
}

function ownerStatementOf({ enrollment }: { enrollment: LocalEnrollmentRecord }): SqlStatement[] {
  const { newOwner, ownerId, passkey } = enrollment;
  if (newOwner === null) return [];
  return [
    {
      sql: OWNER_STATEMENT,
      params: [
        ownerId,
        newOwner.displayName,
        passkey.createdAt,
        newOwner.locale,
        newOwner.localeSource,
        newOwner.timeZone,
        newOwner.timeZoneSource,
      ],
    },
  ];
}

export function sqlLocalOwnerRepository({ database }: { database: Pick<SqlDatabase, 'transaction'> }): LocalOwnerRepository {
  return {
    enrollPasskey: ({ enrollment }) => database.transaction([...ownerStatementOf({ enrollment }), passkeyStatementOf({ enrollment })]),
  };
}
