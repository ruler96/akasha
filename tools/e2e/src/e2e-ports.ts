import type { DirectoryInspectionPort } from './directory-inspection-port';
import { wranglerDirectoryInspectionOf } from './adapters/wrangler-directory-inspection';

export function e2ePortsOf({ directory }: { directory: string }): { directoryInspection: DirectoryInspectionPort } {
  return { directoryInspection: wranglerDirectoryInspectionOf({ directory }) };
}
