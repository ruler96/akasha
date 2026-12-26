import type { DirectoryInspectionPort } from './directory-inspection-port';
import { wranglerDirectoryInspectionOf } from './adapters/wrangler-directory-inspection';
import { serverProcessOf } from './adapters/server-process-adapter';
import type { ServerProcessPort } from './server-process-port';

export function e2ePortsOf({ directory }: { directory: string }): {
  directoryInspection: DirectoryInspectionPort;
  serverProcess: ServerProcessPort;
} {
  return { directoryInspection: wranglerDirectoryInspectionOf({ directory }), serverProcess: serverProcessOf() };
}
