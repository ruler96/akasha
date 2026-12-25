import type { SeenFile } from './watch-changes.types';
import type { NotImportedItem } from './watch-not-imported.types';

export type WatchFolder = { folder: string; box: string };

export type WatchCycleResult = { seen: Record<string, SeenFile>; removed: string[]; notImported: NotImportedItem[] };
