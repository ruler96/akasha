import { directoryStoreOf } from '../../src/adapters/d1-directory-store';
import type { DirectoryStore } from '../../src/directory-port';

export function testDirectoryStoreOf({ database }: { database: D1Database }): DirectoryStore {
  return directoryStoreOf({ directory: database });
}
