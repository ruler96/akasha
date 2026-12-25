import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach } from 'vitest';
import { nodeFileSystemOf } from './file-system-adapter';
import { describeFileSystemContract, type FileSystemWorkspace } from '../../../../libs/core/test/file-system-contract';

const WORKSPACE_PREFIX = 'file-system-contract-';
let roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  roots = [];
});

async function createWorkspace(): Promise<FileSystemWorkspace> {
  const root = await mkdtemp(join(tmpdir(), WORKSPACE_PREFIX));
  roots.push(root);
  return { fileSystem: nodeFileSystemOf(), root };
}

describeFileSystemContract({ name: 'node file system adapter', createWorkspace });
