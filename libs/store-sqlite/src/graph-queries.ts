export function placeholders({ values }: { values: SqlParameter[] }): string {
  return values.map(() => '?').join(', ');
}
import type { SqlParameter } from './types/sql-database.types';
