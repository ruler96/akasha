import type { DirectoryInspectionPort } from './directory-inspection-port';
import { wranglerDirectoryInspectionOf } from './adapters/wrangler-directory-inspection';
import { wranglerServerOf } from './adapters/wrangler-server-adapter';
import type { WranglerServerPort } from './wrangler-server-port';

export function e2ePortsOf({ directory }: { directory: string }): {
  directoryInspection: DirectoryInspectionPort;
  wranglerServer: WranglerServerPort;
} {
  return { directoryInspection: wranglerDirectoryInspectionOf({ directory }), wranglerServer: wranglerServerOf() };
}
