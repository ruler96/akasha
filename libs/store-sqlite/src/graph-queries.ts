import {
  boxScopeOf,
  domainsAllowedFor,
  sensitivitiesAllowedFor,
  type GrantScope,
  type SqlParameter,
  type SqlStatement,
} from '@akasha/core';
import { boxVisibilitySql } from './box-scope-sql';

export function placeholders({ values }: { values: SqlParameter[] }): string {
  return values.map(() => '?').join(', ');
}

export function scopeCondition({ scope, prefix }: { scope: GrantScope; prefix: string }): SqlStatement {
  const domains = domainsAllowedFor({ role: scope.role });
  const sensitivities = sensitivitiesAllowedFor({ role: scope.role });
  const visibility = boxVisibilitySql({ boxScope: boxScopeOf({ scope }), alias: 'visible_box.' });
  return {
    sql: `${prefix}domain IN (${placeholders({ values: domains })}) AND ${prefix}sensitivity IN (${placeholders({ values: sensitivities })})
      AND ${prefix}box_id IN (SELECT visible_box.id FROM boxes visible_box WHERE ${visibility.sql})`,
    params: [...domains, ...sensitivities, ...visibility.params],
  };
}

export function scopeClause({ scope, prefix }: { scope: GrantScope; prefix: string }): SqlStatement {
  const condition = scopeCondition({ scope, prefix });
  return { sql: ` AND ${condition.sql}`, params: condition.params };
}
