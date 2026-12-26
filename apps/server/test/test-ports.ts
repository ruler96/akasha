import { testEnvironment } from './adapters/test-worker';
import { directoryTestOf } from './adapters/directory-test';
import { directoryRecoveryOf } from './adapters/directory-recovery';
import { testExtractionOf } from './adapters/extraction';
import { testDirectoryStoreOf } from './adapters/directory-store';
import { testUnavailablePreparationOf } from './adapters/unavailable-preparation';
import type { DirectoryRecoveryPort } from './directory-recovery-port';
import type { DirectoryTestPort } from './directory-test-port';
import type { ExtractionTestPort } from './extraction-port';
import type { DirectoryStore } from '../src/types/directory.types';
import type { MediaPreparationPort } from '../src/media-preparation-port';

export function testPortsOf(): {
  directory: DirectoryTestPort;
  recovery: DirectoryRecoveryPort;
  directoryStore: DirectoryStore;
  unavailablePreparation: MediaPreparationPort;
  extraction: ExtractionTestPort;
} {
  return {
    directory: directoryTestOf({ database: testEnvironment.DIRECTORY }),
    recovery: directoryRecoveryOf({ database: testEnvironment.DIRECTORY }),
    directoryStore: testDirectoryStoreOf({ database: testEnvironment.DIRECTORY }),
    unavailablePreparation: testUnavailablePreparationOf(),
    extraction: testExtractionOf(),
  };
}
