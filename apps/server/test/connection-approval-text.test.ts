import { AgentRole, DEFAULT_LOCALE } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { allBoxesTextOf } from '../src/connection-approval';

describe('the text of an approval for all boxes', () => {
  it('says the owner role grants every box and the account-wide tools', () => {
    expect(allBoxesTextOf({ role: AgentRole.Owner, locale: DEFAULT_LOCALE })).toBe(
      'Every box, including restricted boxes, and the account-wide owner tools (export, import, connections, passkeys)',
    );
  });

  it.each(Object.values(AgentRole).filter((role) => role !== AgentRole.Owner))(
    'says %s grants every non-restricted box it allows',
    (role) => {
      expect(allBoxesTextOf({ role, locale: DEFAULT_LOCALE })).toBe('Every non-restricted box this role allows');
    },
  );
});
