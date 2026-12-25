import { AgentRole, boxScopeOf, type GrantScope } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { boxScopeConditionSql, rowScopeClauseSql } from '../src/box-scope-sql';

const OWNER_SCOPE: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };
const SCOPES: GrantScope[] = [
  OWNER_SCOPE,
  { role: AgentRole.Mentor, allowedBoxes: null },
  { role: AgentRole.Legal, allowedBoxes: ['work-personal', 'home'] },
];
const PREFIXES = ['', 'h.', 'visible.', 'successor.'];

describe('boxScopeConditionSql filters rows by the decided box scope', () => {
  it.each(SCOPES.flatMap((scope) => PREFIXES.map((prefix) => ({ scope, prefix }))))(
    'builds domain, sensitivity and visible box filters for $scope.role with prefix "$prefix"',
    ({ scope, prefix }) => {
      const boxScope = boxScopeOf({ scope });
      const condition = boxScopeConditionSql({ boxScope, prefix });
      expect(condition.sql).toContain(`${prefix}domain IN (`);
      expect(condition.sql).toContain(`${prefix}sensitivity IN (`);
      expect(condition.sql).toContain(`${prefix}box_id IN (SELECT visible_box.id FROM boxes visible_box WHERE`);
      expect(condition.params.slice(0, boxScope.domains.length)).toEqual(boxScope.domains);
      expect(condition.params.slice(boxScope.domains.length, boxScope.domains.length + boxScope.sensitivities.length)).toEqual(
        boxScope.sensitivities,
      );
    },
  );
});

describe('rowScopeClauseSql is the same condition with the leading AND', () => {
  it('prefixes the condition with AND and keeps the parameters', () => {
    const boxScope = boxScopeOf({ scope: OWNER_SCOPE });
    const condition = boxScopeConditionSql({ boxScope, prefix: 'h.' });
    expect(rowScopeClauseSql({ boxScope, prefix: 'h.' })).toEqual({ sql: ` AND ${condition.sql}`, params: condition.params });
  });
});
