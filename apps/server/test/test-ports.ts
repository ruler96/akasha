import { testEnvironment } from './adapters/test-worker';
import { directoryTestOf } from './adapters/directory-test';
import { directoryInspectionOf } from './adapters/directory-inspection';
import type { DirectoryInspectionPort } from './directory-inspection-port';
import type { DirectoryTestPort } from './directory-test-port';

export function testPortsOf(): { directory: DirectoryTestPort; directoryInspection: DirectoryInspectionPort } {
  return {
    directory: directoryTestOf({ database: testEnvironment.DIRECTORY }),
    directoryInspection: directoryInspectionOf({ database: testEnvironment.DIRECTORY }),
  };
}
