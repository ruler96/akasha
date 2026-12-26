import { testEnvironment } from './adapters/test-worker';
import { directoryTestOf } from './adapters/directory-test';
import { directoryInspectionOf } from './adapters/directory-inspection';
import { inviteStatementOf } from './adapters/invite-statement';
import type { DirectoryInspectionPort } from './directory-inspection-port';
import type { DirectoryTestPort } from './directory-test-port';
import type { InviteStatementPort } from './invite-statement-port';

export function testPortsOf(): {
  directory: DirectoryTestPort;
  directoryInspection: DirectoryInspectionPort;
  inviteStatement: InviteStatementPort;
} {
  return {
    directory: directoryTestOf({ database: testEnvironment.DIRECTORY }),
    directoryInspection: directoryInspectionOf({ database: testEnvironment.DIRECTORY }),
    inviteStatement: inviteStatementOf(),
  };
}
