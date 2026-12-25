import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SymlinkPolicy, WriteDisposition, type FileSystem } from '../../src/file-system-port';

const FILE_MODE = 0o600;
const DIRECTORY_MODE = 0o700;
const TEXT = 'first\n';
const APPENDED_TEXT = 'second\n';
const EARLIER_MILLISECONDS = 1_000;
const TEMPORARY_PREFIX = 'staging-';

export type FileSystemWorkspace = { fileSystem: FileSystem; root: string };

export function describeFileSystemContract({
  name,
  createWorkspace,
}: {
  name: string;
  createWorkspace: () => Promise<FileSystemWorkspace>;
}): void {
  describe(`${name} honours the FileSystem contract`, () => {
    it('writes text that reads back, and truncates on a plain write', async () => {
      const { fileSystem, root } = await createWorkspace();
      const path = join(root, 'note.txt');
      await fileSystem.writeText({
        path,
        text: 'old',
        mode: FILE_MODE,
        disposition: WriteDisposition.Truncate,
        symlinkPolicy: SymlinkPolicy.Follow,
      });
      await fileSystem.writeText({
        path,
        text: TEXT,
        mode: FILE_MODE,
        disposition: WriteDisposition.Truncate,
        symlinkPolicy: SymlinkPolicy.Follow,
      });
      expect(await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow })).toBe(TEXT);
    });

    it('appends to an existing file and creates a missing one', async () => {
      const { fileSystem, root } = await createWorkspace();
      const path = join(root, 'log.txt');
      await fileSystem.writeText({
        path,
        text: TEXT,
        mode: FILE_MODE,
        disposition: WriteDisposition.Append,
        symlinkPolicy: SymlinkPolicy.Follow,
      });
      await fileSystem.writeText({
        path,
        text: APPENDED_TEXT,
        mode: FILE_MODE,
        disposition: WriteDisposition.Append,
        symlinkPolicy: SymlinkPolicy.Follow,
      });
      expect(await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow })).toBe(`${TEXT}${APPENDED_TEXT}`);
    });

    it('refuses to overwrite on an exclusive create', async () => {
      const { fileSystem, root } = await createWorkspace();
      const path = join(root, 'lock.txt');
      await fileSystem.writeText({
        path,
        text: TEXT,
        mode: FILE_MODE,
        disposition: WriteDisposition.ExclusiveCreate,
        symlinkPolicy: SymlinkPolicy.Refuse,
      });
      await expect(
        fileSystem.writeText({
          path,
          text: APPENDED_TEXT,
          mode: FILE_MODE,
          disposition: WriteDisposition.ExclusiveCreate,
          symlinkPolicy: SymlinkPolicy.Refuse,
        }),
      ).rejects.toMatchObject({ code: 'EEXIST' });
      expect(await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow })).toBe(TEXT);
    });

    it('reports a missing file as ENOENT', async () => {
      const { fileSystem, root } = await createWorkspace();
      await expect(fileSystem.readText({ path: join(root, 'absent.txt'), symlinkPolicy: SymlinkPolicy.Follow })).rejects.toMatchObject({
        code: 'ENOENT',
      });
    });

    it('reports the size and the modified time, and sets the modified time', async () => {
      const { fileSystem, root } = await createWorkspace();
      const path = join(root, 'stamp.txt');
      await fileSystem.writeText({
        path,
        text: TEXT,
        mode: FILE_MODE,
        disposition: WriteDisposition.Truncate,
        symlinkPolicy: SymlinkPolicy.Follow,
      });
      await fileSystem.setModifiedTime({ path, at: new Date(EARLIER_MILLISECONDS) });
      expect(await fileSystem.statOf({ path })).toEqual({ size: TEXT.length, modifiedMilliseconds: EARLIER_MILLISECONDS });
    });

    it('creates nested directories and lists their names', async () => {
      const { fileSystem, root } = await createWorkspace();
      const directory = join(root, 'a', 'b');
      await fileSystem.makeDirectory({ path: directory, mode: DIRECTORY_MODE });
      await fileSystem.writeText({
        path: join(directory, 'x.txt'),
        text: TEXT,
        mode: FILE_MODE,
        disposition: WriteDisposition.Truncate,
        symlinkPolicy: SymlinkPolicy.Follow,
      });
      expect(await fileSystem.listNames({ path: directory })).toEqual(['x.txt']);
    });

    it('renames a file, and removes a file or a whole tree', async () => {
      const { fileSystem, root } = await createWorkspace();
      const directory = join(root, 'tree');
      await fileSystem.makeDirectory({ path: join(directory, 'inner'), mode: null });
      await fileSystem.writeText({
        path: join(directory, 'inner', 'c.txt'),
        text: TEXT,
        mode: FILE_MODE,
        disposition: WriteDisposition.Truncate,
        symlinkPolicy: SymlinkPolicy.Follow,
      });
      await fileSystem.rename({ from: join(directory, 'inner', 'c.txt'), to: join(directory, 'moved.txt') });
      expect(await fileSystem.readText({ path: join(directory, 'moved.txt'), symlinkPolicy: SymlinkPolicy.Follow })).toBe(TEXT);
      await fileSystem.remove({ path: join(directory, 'moved.txt') });
      await fileSystem.removeTree({ path: directory });
      await expect(fileSystem.listNames({ path: directory })).rejects.toMatchObject({ code: 'ENOENT' });
    });

    it('makes a temporary directory under the parent with the prefix', async () => {
      const { fileSystem, root } = await createWorkspace();
      const temporary = await fileSystem.makeTemporaryDirectory({ parent: root, prefix: TEMPORARY_PREFIX });
      expect(temporary.startsWith(join(root, TEMPORARY_PREFIX))).toBe(true);
      expect(await fileSystem.listNames({ path: root })).toContain(temporary.slice(root.length + 1));
    });
  });
}
