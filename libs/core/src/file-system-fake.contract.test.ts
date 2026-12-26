import type { Clock } from './clock-port';
import { createFakeFileSystem } from '../test/fake-file-system';
import { describeFileSystemContract, type FileSystemWorkspace } from '../test-support';

const WORKSPACE_DIRECTORY = '/fake-workspace';
const WORKSPACE_CLOCK_MILLISECONDS = 0;
const workspaceClock: Clock = { now: () => WORKSPACE_CLOCK_MILLISECONDS };

async function createWorkspace(): Promise<FileSystemWorkspace> {
  const fileSystem = createFakeFileSystem({ clock: workspaceClock.now });
  await fileSystem.makeDirectory({ path: WORKSPACE_DIRECTORY, mode: null });
  return { fileSystem, root: WORKSPACE_DIRECTORY };
}

describeFileSystemContract({ name: 'fake file system', createWorkspace });
