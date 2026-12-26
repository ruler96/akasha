import { testEnvironment } from './adapters/test-worker';
import { directoryTestOf } from './adapters/directory-test';
import type { DirectoryTestPort } from './directory-test-port';

export function testPortsOf(): { directory: DirectoryTestPort } {
  return { directory: directoryTestOf({ database: testEnvironment.DIRECTORY }) };
}
