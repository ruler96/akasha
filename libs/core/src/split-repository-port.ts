import type { SplitParent, SplitProgress, SplitSibling } from './types/media-split.types';
import type { WriteOperation } from './types/unit-of-work.types';

export type SplitRepository = {
  progressOf({ sourceId, sha256 }: { sourceId: string; sha256: string }): Promise<SplitProgress | null>;
  parentOf({ sourceId }: { sourceId: string }): Promise<SplitParent | null>;
  saveProgressOperation({ sourceId, sha256, progress }: { sourceId: string; sha256: string; progress: SplitProgress }): WriteOperation;
  deleteProgressOperation({ sourceId, sha256 }: { sourceId: string; sha256: string }): WriteOperation;
  partLinkOperation({ partId, parentId, partIndex }: { partId: string; parentId: string; partIndex: number }): WriteOperation;
  siblingsOf({ parentId }: { parentId: string }): Promise<SplitSibling[]>;
  descendantIds({ sourceId }: { sourceId: string }): Promise<string[]>;
};
