import { AgentRole, type GrantScope, type ReadableSourceRow, type RoleReadModel } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { attachmentProblemOf } from '../src/handoffs';

const OWNER_SCOPE: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };
const HOME_SLUG = 'home-problem';
const VAULT_SLUG = 'vault-problem';

function readModelOf({ rows }: { rows: Record<string, string> }): Pick<RoleReadModel, 'readableSource'> {
  const readableSource = async ({ sourceId }: { sourceId: string }): Promise<ReadableSourceRow | null> => {
    const box = rows[sourceId];
    if (box === undefined) return null;
    return { sourceId, box } as ReadableSourceRow;
  };
  return { readableSource };
}

describe('attachmentProblemOf', () => {
  it('is null when every attachment is readable and in the handoff box', async () => {
    const roleReadModel = readModelOf({ rows: { a: HOME_SLUG, b: HOME_SLUG } });
    expect(await attachmentProblemOf({ roleReadModel, scope: OWNER_SCOPE, boxSlug: HOME_SLUG, sourceIds: ['a', 'b'] })).toBeNull();
  });

  it('is null for an empty attachment list', async () => {
    const roleReadModel = readModelOf({ rows: {} });
    expect(await attachmentProblemOf({ roleReadModel, scope: OWNER_SCOPE, boxSlug: HOME_SLUG, sourceIds: [] })).toBeNull();
  });

  it('names the first source the reader cannot see as not found', async () => {
    const roleReadModel = readModelOf({ rows: { a: HOME_SLUG } });
    expect(await attachmentProblemOf({ roleReadModel, scope: OWNER_SCOPE, boxSlug: HOME_SLUG, sourceIds: ['a', 'ghost'] })).toBe(
      'Source ghost not found',
    );
  });

  it('names the box of a source from another box', async () => {
    const roleReadModel = readModelOf({ rows: { a: VAULT_SLUG } });
    expect(await attachmentProblemOf({ roleReadModel, scope: OWNER_SCOPE, boxSlug: HOME_SLUG, sourceIds: ['a'] })).toBe(
      `Source a is in box ${VAULT_SLUG}, not ${HOME_SLUG}`,
    );
  });

  it('refuses a repeated id before reading any source', async () => {
    const roleReadModel = readModelOf({ rows: { a: HOME_SLUG } });
    expect(await attachmentProblemOf({ roleReadModel, scope: OWNER_SCOPE, boxSlug: HOME_SLUG, sourceIds: ['a', 'a'] })).toBe(
      'Source a is listed twice',
    );
  });
});
