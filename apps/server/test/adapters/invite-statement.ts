import type { InviteStatementPort } from '../invite-statement-port';

const INSERT_PREFIX = 'INSERT INTO invites';

function quoted({ value }: { value: string }): string {
  return `'${value.replaceAll("'", "''")}'`;
}

export function inviteStatementOf(): InviteStatementPort {
  return {
    expectedOf: ({ tokenHash, label, ownerId, createdAt, expiresAt }) =>
      `${INSERT_PREFIX} (token_hash, label, owner_id, created_at, expires_at) VALUES (${quoted({ value: tokenHash })}, ${quoted({ value: label })}, ${ownerId === null ? 'NULL' : quoted({ value: ownerId })}, ${quoted({ value: createdAt })}, ${quoted({ value: expiresAt })})`,
    isInsert: ({ statement }) => statement.includes(INSERT_PREFIX),
  };
}
