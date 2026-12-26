import { testEnvironment } from './adapters/test-worker';
import { directoryTestOf } from './adapters/directory-test';
import { directoryInspectionOf } from './adapters/directory-inspection';
import { inviteStatementOf } from './adapters/invite-statement';
import { testDirectoryStoreOf } from './adapters/directory-store';
import { testUnavailablePreparationOf } from './adapters/unavailable-preparation';
import type { DirectoryInspectionPort } from './directory-inspection-port';
import type { DirectoryTestPort } from './directory-test-port';
import type { InviteStatementPort } from './invite-statement-port';
import type { DirectoryStore } from '../src/types/directory.types';
import type { MediaPreparationPort } from '../src/media-preparation-port';

export function testPortsOf(): {
  directory: DirectoryTestPort;
  directoryInspection: DirectoryInspectionPort;
  inviteStatement: InviteStatementPort;
  directoryStore: DirectoryStore;
  unavailablePreparation: MediaPreparationPort;
} {
  return {
    directory: directoryTestOf({ database: testEnvironment.DIRECTORY }),
    directoryInspection: directoryInspectionOf({ database: testEnvironment.DIRECTORY }),
    inviteStatement: inviteStatementOf(),
    directoryStore: testDirectoryStoreOf({ database: testEnvironment.DIRECTORY }),
    unavailablePreparation: testUnavailablePreparationOf(),
  };
}
