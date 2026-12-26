import type { FileSystem } from './file-system-port';
import { nodeFileSystemOf } from './adapters/node-file-system-adapter';

export function benchmarkFileSystemPortsOf(): { fileSystem: FileSystem } {
  return { fileSystem: nodeFileSystemOf() };
}
