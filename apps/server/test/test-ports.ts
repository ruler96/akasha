import { testEnvironment } from './adapters/test-worker';
import { directoryTestOf } from './adapters/directory-test';
import { ownerDeletionBindingsOf } from './adapters/owner-deletion-bindings';
import type { OwnerDeletionBindingsPort } from './owner-deletion-bindings-port';
import { directoryOwnerRowsOf } from './adapters/directory-owner-rows';
import type { DirectoryOwnerRowsPort } from './directory-owner-rows-port';
import type { DirectoryTestPort } from './directory-test-port';

export function testPortsOf(): {
  directory: DirectoryTestPort;
  ownerRows: DirectoryOwnerRowsPort;
  ownerDeletionBindings: OwnerDeletionBindingsPort;
} {
  return {
    directory: directoryTestOf({ database: testEnvironment.DIRECTORY }),
    ownerRows: directoryOwnerRowsOf({ database: testEnvironment.DIRECTORY }),
    ownerDeletionBindings: ownerDeletionBindingsOf(),
  };
}
