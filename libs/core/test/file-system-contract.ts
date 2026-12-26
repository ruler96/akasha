import { describe, expect, it } from 'vitest';
import { DigestAlgorithm, FileEntryKind, SymlinkPolicy, WriteDisposition } from '../src/file-system';
import type { FileSystem } from '../src/file-system-port';

const FILE_MODE = 0o600;
const DIRECTORY_MODE = 0o700;
const TEXT = 'first\n';
const APPENDED_TEXT = 'second\n';
const EARLIER_MILLISECONDS = 1_000;
const TEMPORARY_PREFIX = 'staging-';
const MISSING_FILE_CODE = 'ENOENT';
const EXISTS_CODE = 'EEXIST';
const BINARY_BYTES = Uint8Array.from([0, 255, 10, 128]);
const TEXT_SHA256 = 'b640e840b19d378660b32fb51ae18d67dccb4a8596a29e7bd72c1b2ae5928f41';

export type FileSystemWorkspace = { fileSystem: FileSystem; root: string };

function writeOf({
  fileSystem,
  path,
  text,
  disposition,
}: {
  fileSystem: FileSystem;
  path: string;
  text: string;
  disposition: WriteDisposition;
}): Promise<void> {
  return fileSystem.writeText({ path, text, mode: FILE_MODE, disposition, symlinkPolicy: SymlinkPolicy.Follow });
}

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
      const path = `${root}/note.txt`;
      await writeOf({ fileSystem, path, text: 'old', disposition: WriteDisposition.Truncate });
      await writeOf({ fileSystem, path, text: TEXT, disposition: WriteDisposition.Truncate });
      expect(await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow })).toBe(TEXT);
    });

    it('appends to an existing file and creates a missing one', async () => {
      const { fileSystem, root } = await createWorkspace();
      const path = `${root}/log.txt`;
      await writeOf({ fileSystem, path, text: TEXT, disposition: WriteDisposition.Append });
      await writeOf({ fileSystem, path, text: APPENDED_TEXT, disposition: WriteDisposition.Append });
      expect(await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow })).toBe(`${TEXT}${APPENDED_TEXT}`);
    });

    it('refuses to overwrite on an exclusive create', async () => {
      const { fileSystem, root } = await createWorkspace();
      const path = `${root}/lock.txt`;
      await writeOf({ fileSystem, path, text: TEXT, disposition: WriteDisposition.ExclusiveCreate });
      await expect(writeOf({ fileSystem, path, text: APPENDED_TEXT, disposition: WriteDisposition.ExclusiveCreate })).rejects.toMatchObject(
        {
          code: EXISTS_CODE,
        },
      );
      expect(await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow })).toBe(TEXT);
    });

    it('reads the lines of a file, with CRLF, blank lines, and an optional final line break', async () => {
      const { fileSystem, root } = await createWorkspace();
      await fileSystem.writeText({
        path: `${root}/lines.txt`,
        text: 'first\r\nsecond\n\nthird',
        mode: FILE_MODE,
        disposition: WriteDisposition.Truncate,
        symlinkPolicy: SymlinkPolicy.Follow,
      });
      const lines: string[] = [];
      for await (const line of fileSystem.linesOf({ path: `${root}/lines.txt`, symlinkPolicy: SymlinkPolicy.Follow })) lines.push(line);
      expect(lines).toEqual(['first', 'second', '', 'third']);
    });

    it('reports whether a file or a directory exists', async () => {
      const { fileSystem, root } = await createWorkspace();
      await fileSystem.writeText({
        path: `${root}/present.txt`,
        text: TEXT,
        mode: FILE_MODE,
        disposition: WriteDisposition.Truncate,
        symlinkPolicy: SymlinkPolicy.Follow,
      });
      expect(await fileSystem.existsOf({ path: `${root}/present.txt` })).toBe(true);
      expect(await fileSystem.existsOf({ path: root })).toBe(true);
      expect(await fileSystem.existsOf({ path: `${root}/absent.txt` })).toBe(false);
    });

    it('reports a missing file as ENOENT', async () => {
      const { fileSystem, root } = await createWorkspace();
      await expect(fileSystem.readText({ path: `${root}/absent.txt`, symlinkPolicy: SymlinkPolicy.Follow })).rejects.toMatchObject({
        code: MISSING_FILE_CODE,
      });
    });

    it('answers null for a missing file and the content for a present one', async () => {
      const { fileSystem, root } = await createWorkspace();
      const path = `${root}/maybe.txt`;
      expect(await fileSystem.readTextIfPresent({ path, symlinkPolicy: SymlinkPolicy.Follow })).toBeNull();
      await writeOf({ fileSystem, path, text: TEXT, disposition: WriteDisposition.Truncate });
      expect(await fileSystem.readTextIfPresent({ path, symlinkPolicy: SymlinkPolicy.Follow })).toBe(TEXT);
    });

    it('answers null for the status of a missing file and the status of a present one', async () => {
      const { fileSystem, root } = await createWorkspace();
      const path = `${root}/maybe.txt`;
      expect(await fileSystem.statIfPresent({ path })).toBeNull();
      await writeOf({ fileSystem, path, text: TEXT, disposition: WriteDisposition.Truncate });
      expect(await fileSystem.statIfPresent({ path })).toEqual(await fileSystem.statOf({ path }));
    });

    it('sets the modified time of a present file and reports a missing one without failing', async () => {
      const { fileSystem, root } = await createWorkspace();
      const path = `${root}/maybe.txt`;
      expect(await fileSystem.setModifiedTimeIfPresent({ path, at: new Date(EARLIER_MILLISECONDS) })).toBe(false);
      await writeOf({ fileSystem, path, text: TEXT, disposition: WriteDisposition.Truncate });
      expect(await fileSystem.setModifiedTimeIfPresent({ path, at: new Date(EARLIER_MILLISECONDS) })).toBe(true);
      expect((await fileSystem.statOf({ path })).modifiedMilliseconds).toBe(EARLIER_MILLISECONDS);
    });

    it('answers null for the names of a missing directory and the names of a present one', async () => {
      const { fileSystem, root } = await createWorkspace();
      const directory = `${root}/maybe`;
      expect(await fileSystem.listNamesIfPresent({ path: directory })).toBeNull();
      await fileSystem.makeDirectory({ path: directory, mode: null });
      await writeOf({ fileSystem, path: `${directory}/x.txt`, text: TEXT, disposition: WriteDisposition.Truncate });
      expect(await fileSystem.listNamesIfPresent({ path: directory })).toEqual(['x.txt']);
    });

    it('reports the size and the modified time, and sets the modified time', async () => {
      const { fileSystem, root } = await createWorkspace();
      const path = `${root}/stamp.txt`;
      await writeOf({ fileSystem, path, text: TEXT, disposition: WriteDisposition.Truncate });
      await fileSystem.setModifiedTime({ path, at: new Date(EARLIER_MILLISECONDS) });
      expect(await fileSystem.statOf({ path })).toEqual({ size: TEXT.length, modifiedMilliseconds: EARLIER_MILLISECONDS, mode: FILE_MODE });
    });

    it('writes bytes that read back unchanged, including bytes that are not UTF-8', async () => {
      const { fileSystem, root } = await createWorkspace();
      const path = `${root}/image.bin`;
      await fileSystem.writeBytes({
        path,
        bytes: BINARY_BYTES,
        mode: FILE_MODE,
        disposition: WriteDisposition.Truncate,
        symlinkPolicy: SymlinkPolicy.Refuse,
      });
      expect(await fileSystem.readBytes({ path, symlinkPolicy: SymlinkPolicy.Follow })).toEqual(BINARY_BYTES);
    });

    it('appends bytes to an existing file', async () => {
      const { fileSystem, root } = await createWorkspace();
      const path = `${root}/image.bin`;
      await fileSystem.writeBytes({
        path,
        bytes: BINARY_BYTES,
        mode: FILE_MODE,
        disposition: WriteDisposition.Truncate,
        symlinkPolicy: SymlinkPolicy.Refuse,
      });
      await fileSystem.writeBytes({
        path,
        bytes: BINARY_BYTES,
        mode: FILE_MODE,
        disposition: WriteDisposition.Append,
        symlinkPolicy: SymlinkPolicy.Refuse,
      });
      expect(await fileSystem.readBytes({ path, symlinkPolicy: SymlinkPolicy.Follow })).toEqual(
        Uint8Array.from([...BINARY_BYTES, ...BINARY_BYTES]),
      );
    });

    it('reads a range of bytes from an offset, clipped at the end of the file', async () => {
      const { fileSystem, root } = await createWorkspace();
      const path = `${root}/image.bin`;
      await fileSystem.writeBytes({
        path,
        bytes: BINARY_BYTES,
        mode: FILE_MODE,
        disposition: WriteDisposition.Truncate,
        symlinkPolicy: SymlinkPolicy.Refuse,
      });
      expect(await fileSystem.readRange({ path, offset: 1, length: 2, symlinkPolicy: SymlinkPolicy.Follow })).toEqual(
        Uint8Array.from([255, 10]),
      );
      expect(await fileSystem.readRange({ path, offset: 2, length: 100, symlinkPolicy: SymlinkPolicy.Follow })).toEqual(
        Uint8Array.from([10, 128]),
      );
    });

    it('reports a missing file read as bytes as ENOENT', async () => {
      const { fileSystem, root } = await createWorkspace();
      await expect(fileSystem.readBytes({ path: `${root}/absent.bin`, symlinkPolicy: SymlinkPolicy.Follow })).rejects.toMatchObject({
        code: MISSING_FILE_CODE,
      });
    });

    it('sets the mode of a directory it created', async () => {
      const { fileSystem, root } = await createWorkspace();
      const directory = `${root}/owned`;
      await fileSystem.makeDirectory({ path: directory, mode: null });
      await expect(fileSystem.setMode({ path: directory, mode: DIRECTORY_MODE })).resolves.toBeUndefined();
    });

    it('creates nested directories and lists their names', async () => {
      const { fileSystem, root } = await createWorkspace();
      const directory = `${root}/a/b`;
      await fileSystem.makeDirectory({ path: directory, mode: DIRECTORY_MODE });
      await writeOf({ fileSystem, path: `${directory}/x.txt`, text: TEXT, disposition: WriteDisposition.Truncate });
      expect(await fileSystem.listNames({ path: directory })).toEqual(['x.txt']);
    });

    it('renames a file, and removes a file or a whole tree', async () => {
      const { fileSystem, root } = await createWorkspace();
      const directory = `${root}/tree`;
      await fileSystem.makeDirectory({ path: `${directory}/inner`, mode: null });
      await writeOf({ fileSystem, path: `${directory}/inner/c.txt`, text: TEXT, disposition: WriteDisposition.Truncate });
      await fileSystem.rename({ from: `${directory}/inner/c.txt`, to: `${directory}/moved.txt` });
      expect(await fileSystem.readText({ path: `${directory}/moved.txt`, symlinkPolicy: SymlinkPolicy.Follow })).toBe(TEXT);
      await fileSystem.remove({ path: `${directory}/moved.txt` });
      await fileSystem.removeTree({ path: directory });
      await expect(fileSystem.listNames({ path: directory })).rejects.toMatchObject({ code: MISSING_FILE_CODE });
    });

    it('makes a temporary directory under the parent with the prefix', async () => {
      const { fileSystem, root } = await createWorkspace();
      const temporary = await fileSystem.makeTemporaryDirectory({ parent: root, prefix: TEMPORARY_PREFIX });
      expect(temporary.startsWith(`${root}/${TEMPORARY_PREFIX}`)).toBe(true);
      expect(await fileSystem.listNames({ path: root })).toContain(temporary.slice(root.length + 1));
    });

    it('reports a temporary parent that is an existing directory', async () => {
      const { fileSystem } = await createWorkspace();
      expect(await fileSystem.listNames({ path: fileSystem.temporaryParent() })).toBeInstanceOf(Array);
    });

    it('lists entries with their kind', async () => {
      const { fileSystem, root } = await createWorkspace();
      await fileSystem.makeDirectory({ path: `${root}/kinds/nested`, mode: null });
      await writeOf({ fileSystem, path: `${root}/kinds/note.txt`, text: TEXT, disposition: WriteDisposition.Truncate });
      expect(await fileSystem.entriesOf({ path: `${root}/kinds` })).toEqual(
        expect.arrayContaining([
          { name: 'note.txt', kind: FileEntryKind.File },
          { name: 'nested', kind: FileEntryKind.Directory },
        ]),
      );
    });

    it('digests a file with sha256 without reading it whole into the caller', async () => {
      const { fileSystem, root } = await createWorkspace();
      const path = `${root}/digest.txt`;
      await writeOf({ fileSystem, path, text: TEXT, disposition: WriteDisposition.Truncate });
      expect(await fileSystem.digestOf({ path, algorithm: DigestAlgorithm.Sha256 })).toBe(TEXT_SHA256);
    });
  });
}
