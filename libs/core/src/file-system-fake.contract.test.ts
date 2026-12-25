import { systemClock } from './clock';
import { createFakeFileSystem } from '../test/fake-file-system';
import { describeFileSystemContract, type FileSystemWorkspace } from '../test-support';

const WORKSPACE_DIRECTORY = '/fake-workspace';

async function createWorkspace(): Promise<FileSystemWorkspace> {
  const fileSystem = createFakeFileSystem({ clock: systemClock.now });
  await fileSystem.makeDirectory({ path: WORKSPACE_DIRECTORY, mode: null });
  return { fileSystem, root: WORKSPACE_DIRECTORY };
}

describeFileSystemContract({ name: 'fake file system', createWorkspace });
