import type { BoxRecord } from '@akasha/core';
import type { RoleContext } from './context';

export const BOX_NOT_FOUND_MESSAGE = 'Box not found';

export function findVisibleBox({
  context,
  slug,
}: {
  context: Pick<RoleContext, 'boxRepository' | 'scope'>;
  slug: string;
}): Promise<BoxRecord | null> {
  return context.boxRepository.visibleBoxBySlug({ scope: context.scope, slug });
}
