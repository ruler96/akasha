import type { ConnectionBoxSelection } from '@akasha/core';
import type { GrantSelection } from './types/connection-selection.types';

export function selectionOfGrant({
  selections,
  grantId,
}: {
  selections: GrantSelection[];
  grantId: string;
}): ConnectionBoxSelection | null {
  const found = selections.find((candidate) => candidate.grantId === grantId);
  if (found === undefined) return null;
  return found.selection;
}
