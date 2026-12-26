import { boxScopeOf, type BoxRecord, type BoxRepository, type GrantScope } from '@akasha/core';

export const BOX_NOT_FOUND_MESSAGE = 'Box not found';

export function findVisibleBox({
  boxRepository,
  scope,
  slug,
}: {
  boxRepository: BoxRepository;
  scope: GrantScope;
  slug: string;
}): Promise<BoxRecord | null> {
  return boxRepository.visibleBoxBySlug({ boxScope: boxScopeOf({ scope }), slug });
}
