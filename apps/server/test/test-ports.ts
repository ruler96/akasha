import { testEnvironment } from './adapters/test-worker';
import { directoryTestOf } from './adapters/directory-test';
import { directoryRecoveryOf } from './adapters/directory-recovery';
import { testDirectoryStoreOf } from './adapters/directory-store';
import { directoryOwnerRowsOf } from './adapters/directory-owner-rows';
import { ownerDeletionBindingsOf } from './adapters/owner-deletion-bindings';
import { testUnavailablePreparationOf } from './adapters/unavailable-preparation';
import type { DirectoryOwnerRowsPort } from './directory-owner-rows-port';
import type { OwnerDeletionBindingsPort } from './owner-deletion-bindings-port';
import type { DirectoryRecoveryPort } from './directory-recovery-port';
import type { DirectoryTestPort } from './directory-test-port';
import type { DirectoryStore } from '../src/types/directory.types';
import type { MediaPreparationPort } from '../src/media-preparation-port';

export function testPortsOf(): {
  directory: DirectoryTestPort;
  recovery: DirectoryRecoveryPort;
  directoryStore: DirectoryStore;
  unavailablePreparation: MediaPreparationPort;
  ownerRows: DirectoryOwnerRowsPort;
  ownerDeletionBindings: OwnerDeletionBindingsPort;
} {
  return {
    directory: directoryTestOf({ database: testEnvironment.DIRECTORY }),
    recovery: directoryRecoveryOf({ database: testEnvironment.DIRECTORY }),
    directoryStore: testDirectoryStoreOf({ database: testEnvironment.DIRECTORY }),
    unavailablePreparation: testUnavailablePreparationOf(),
    ownerRows: directoryOwnerRowsOf({ database: testEnvironment.DIRECTORY }),
    ownerDeletionBindings: ownerDeletionBindingsOf(),
  };
}
