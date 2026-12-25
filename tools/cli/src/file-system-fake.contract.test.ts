import { join, sep } from 'node:path';
import { createFakeFileSystem } from '../test/fakes/fake-file-system';
import { describeFileSystemContract, type FileSystemWorkspace } from '../test/contract/file-system-contract';

const WORKSPACE_DIRECTORY = join(sep, 'fake-workspace');

async function createWorkspace(): Promise<FileSystemWorkspace> {
  const fileSystem = createFakeFileSystem();
  await fileSystem.makeDirectory({ path: WORKSPACE_DIRECTORY, mode: null });
  return { fileSystem, root: WORKSPACE_DIRECTORY };
}

describeFileSystemContract({ name: 'fake file system', createWorkspace });
