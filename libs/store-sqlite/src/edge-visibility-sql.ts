import { DATABASE_TRUE, type VisibleOriginPolicy } from '@akasha/core';
import type { SqlParameter } from './types/sql-database.types';
import { placeholders } from './graph-queries';

export function edgeVisibilitySql({ prefix, visibility }: { prefix: string; visibility: VisibleOriginPolicy }): {
  sql: string;
  params: SqlParameter[];
} {
  const ignored = placeholders({ values: visibility.ignoredKinds });
  const injectionFilter = visibility.hidesInjectionSignalled ? ` AND k.injection_signal <> ${DATABASE_TRUE}` : '';
  const visibleOrigin = `k.kind NOT IN (${ignored})${injectionFilter}`;
  const ownBoxOrigin = `JOIN sources s ON s.id = o.source_id WHERE o.edge_id = ${prefix}id AND s.box_id = ${prefix}box_id`;
  return {
    sql: ` AND (NOT EXISTS (SELECT 1 FROM edge_origins_unified o ${ownBoxOrigin})
      OR EXISTS (SELECT 1 FROM edge_origin_kinds k JOIN edge_origins_unified o ON o.id = k.origin_id ${ownBoxOrigin} AND ${visibleOrigin}))`,
    params: [...visibility.ignoredKinds],
  };
}
