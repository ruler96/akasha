import { AgentRole, boxScopeOf, type GrantScope } from '@akasha/core';
import { scopeCondition } from '../../src/adapters/graph-queries';
import { describe, expect, it } from 'vitest';
import { boxScopeConditionSql, rowScopeClauseSql } from '../../src/adapters/box-scope-sql';

const OWNER_SCOPE: GrantScope = { role: AgentRole.Owner, allowedBoxes: null };
const SCOPES: GrantScope[] = [
  OWNER_SCOPE,
  { role: AgentRole.Mentor, allowedBoxes: null },
  { role: AgentRole.Legal, allowedBoxes: ['work-personal', 'home'] },
];
const PREFIXES = ['', 'h.', 'visible.', 'successor.'];

describe('boxScopeConditionSql is byte-identical to the core scopeCondition', () => {
  it.each(SCOPES.flatMap((scope) => PREFIXES.map((prefix) => ({ scope, prefix }))))(
    'builds the same text and parameters for $scope.role with prefix "$prefix"',
    ({ scope, prefix }) => {
      expect(boxScopeConditionSql({ boxScope: boxScopeOf({ scope }), prefix })).toEqual(scopeCondition({ scope, prefix }));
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
