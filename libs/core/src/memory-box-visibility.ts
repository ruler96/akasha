import { AgentRole, type Domain, type Sensitivity } from './contract';
import { DATABASE_FALSE } from './constants';
import type { GrantScope, BoxRecord } from './boxes';
import { domainsAllowedFor, sensitivitiesAllowedFor } from './policy';

export type ScopedRow = { domain: Domain; sensitivity: Sensitivity; boxId: number };

function isBoxVisible({ scope, box }: { scope: GrantScope; box: BoxRecord }): boolean {
  const isOwner = scope.role === AgentRole.Owner;
  const hidesRestricted = !isOwner && scope.allowedBoxes === null;
  return (
    domainsAllowedFor({ role: scope.role }).includes(box.domain) &&
    sensitivitiesAllowedFor({ role: scope.role }).includes(box.sensitivity) &&
    (scope.allowedBoxes === null || scope.allowedBoxes.includes(box.slug)) &&
    !(hidesRestricted && box.restricted !== DATABASE_FALSE) &&
    (isOwner || box.archivedAt === null)
  );
}

export function isRowInScope({ scope, row, boxes }: { scope: GrantScope; row: ScopedRow; boxes: BoxRecord[] }): boolean {
  const box = boxes.find((candidate) => candidate.id === row.boxId);
  if (box === undefined) return false;
  return (
    domainsAllowedFor({ role: scope.role }).includes(row.domain) &&
    sensitivitiesAllowedFor({ role: scope.role }).includes(row.sensitivity) &&
    isBoxVisible({ scope, box })
  );
}
