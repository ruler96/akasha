import { testEnvironment } from './adapters/test-worker';
import { directoryTestOf } from './adapters/directory-test';
import type { DirectoryRecoveryPort } from './directory-recovery-port';
import type { DirectoryTestPort } from './directory-test-port';
import { directoryRecoveryOf } from './adapters/directory-recovery';

export function testPortsOf(): { directory: DirectoryTestPort; recovery: DirectoryRecoveryPort } {
  return {
    directory: directoryTestOf({ database: testEnvironment.DIRECTORY }),
    recovery: directoryRecoveryOf({ database: testEnvironment.DIRECTORY }),
  };
}
