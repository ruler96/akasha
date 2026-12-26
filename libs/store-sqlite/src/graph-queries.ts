import type { SqlParameter } from '@akasha/core';

export function placeholders({ values }: { values: SqlParameter[] }): string {
  return values.map(() => '?').join(', ');
}
