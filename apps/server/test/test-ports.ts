import { testEnvironment } from './adapters/test-worker';
import { directoryTestOf } from './adapters/directory-test';
import { directoryInspectionOf } from './adapters/directory-inspection';
import { testDirectoryStoreOf } from './adapters/directory-store';
import { testUnavailablePreparationOf } from './adapters/unavailable-preparation';
import type { DirectoryInspectionPort } from './directory-inspection-port';
import { directoryRecoveryOf } from './adapters/directory-recovery';
import type { DirectoryRecoveryPort } from './directory-recovery-port';
import type { DirectoryTestPort } from './directory-test-port';
import type { DirectoryStore } from '../src/types/directory.types';
import type { MediaPreparationPort } from '../src/media-preparation-port';

export function testPortsOf(): {
  directory: DirectoryTestPort;
  directoryInspection: DirectoryInspectionPort;
  recovery: DirectoryRecoveryPort;
  directoryStore: DirectoryStore;
  unavailablePreparation: MediaPreparationPort;
} {
  return {
    directory: directoryTestOf({ database: testEnvironment.DIRECTORY }),
    directoryInspection: directoryInspectionOf({ database: testEnvironment.DIRECTORY }),
    recovery: directoryRecoveryOf({ database: testEnvironment.DIRECTORY }),
    directoryStore: testDirectoryStoreOf({ database: testEnvironment.DIRECTORY }),
    unavailablePreparation: testUnavailablePreparationOf(),
  };
}
