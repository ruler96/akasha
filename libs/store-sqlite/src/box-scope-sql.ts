import { DATABASE_FALSE, type BoxScope } from '@akasha/core';
import { jsonInSql } from './json-in-sql';
import type { SqlStatement } from './types/sql-database.types';
import { placeholders } from './graph-queries';

export function boxVisibilitySql({ boxScope, alias }: { boxScope: BoxScope; alias: string }): SqlStatement {
  const conditions: SqlStatement[] = [
    { sql: `${alias}domain IN (${placeholders({ values: boxScope.domains })})`, params: boxScope.domains },
    { sql: `${alias}sensitivity IN (${placeholders({ values: boxScope.sensitivities })})`, params: boxScope.sensitivities },
  ];
  if (boxScope.allowedSlugs !== null) conditions.push(jsonInSql({ column: `${alias}slug`, values: boxScope.allowedSlugs }));
  if (boxScope.hidesRestricted) conditions.push({ sql: `${alias}restricted = ${DATABASE_FALSE}`, params: [] });
  if (boxScope.hidesArchived) conditions.push({ sql: `${alias}archived_at IS NULL`, params: [] });
  return { sql: conditions.map((condition) => condition.sql).join(' AND '), params: conditions.flatMap((condition) => condition.params) };
}

export function boxScopeConditionSql({ boxScope, prefix }: { boxScope: BoxScope; prefix: string }): SqlStatement {
  const visibility = boxVisibilitySql({ boxScope, alias: 'visible_box.' });
  return {
    sql: `${prefix}domain IN (${placeholders({ values: boxScope.domains })}) AND ${prefix}sensitivity IN (${placeholders({ values: boxScope.sensitivities })})
      AND ${prefix}box_id IN (SELECT visible_box.id FROM boxes visible_box WHERE ${visibility.sql})`,
    params: [...boxScope.domains, ...boxScope.sensitivities, ...visibility.params],
  };
}

export function rowScopeClauseSql({ boxScope, prefix }: { boxScope: BoxScope; prefix: string }): SqlStatement {
  const condition = boxScopeConditionSql({ boxScope, prefix });
  return { sql: ` AND ${condition.sql}`, params: condition.params };
}
