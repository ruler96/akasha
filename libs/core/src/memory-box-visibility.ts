import type { ScopedRow } from './types/memory-box-visibility.types';

import { DATABASE_FALSE } from './constants';
import { boxScopeOf } from './boxes';
import type { BoxRecord } from './types/boxes.types';
import type { BoxScope, GrantScope } from './types/boxes.types';

function isBoxInBoxScope({ boxScope, box }: { boxScope: BoxScope; box: BoxRecord }): boolean {
  return (
    boxScope.domains.includes(box.domain) &&
    boxScope.sensitivities.includes(box.sensitivity) &&
    (boxScope.allowedSlugs === null || boxScope.allowedSlugs.includes(box.slug)) &&
    !(boxScope.hidesRestricted && box.restricted !== DATABASE_FALSE) &&
    !(boxScope.hidesArchived && box.archivedAt !== null)
  );
}

export function isRowInBoxScope({ boxScope, row, boxes }: { boxScope: BoxScope; row: ScopedRow; boxes: BoxRecord[] }): boolean {
  const box = boxes.find((candidate) => candidate.id === row.boxId);
  if (box === undefined) return false;
  return boxScope.domains.includes(row.domain) && boxScope.sensitivities.includes(row.sensitivity) && isBoxInBoxScope({ boxScope, box });
}

export function isRowInScope({ scope, row, boxes }: { scope: GrantScope; row: ScopedRow; boxes: BoxRecord[] }): boolean {
  return isRowInBoxScope({ boxScope: boxScopeOf({ scope }), row, boxes });
}
