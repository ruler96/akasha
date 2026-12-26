import type { FileSystem } from '../file-system-port';

export type Budget = { path: string; limitUsd: number; spentUsd: number; calls: number; fileSystem: FileSystem };
