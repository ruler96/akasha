import { join } from 'node:path';
import { SymlinkPolicy, WriteDisposition, type FileSystem } from '@akasha/core';
import { MediaToolFailedError, MissingToolError, type MediaPreparer, MediaTool } from '@akasha/media-preparer';

const RENDITION_MODE = 0o600;

export type FakeRendition = { mime: string; content: string };

export type FakeMediaPreparer = { preparer: MediaPreparer; calls: string[]; directories: string[] };

export function createFakeMediaPreparer({
  fileSystem,
  renditions,
  failingSha256s = [],
  isToolMissing = false,
}: {
  fileSystem: FileSystem;
  renditions: Map<string, FakeRendition[]>;
  failingSha256s?: string[];
  isToolMissing?: boolean;
}): FakeMediaPreparer {
  const calls: string[] = [];
  const directories: string[] = [];
  const preparer: MediaPreparer = async ({ label, directory }) => {
    calls.push(label);
    directories.push(directory);
    if (isToolMissing) throw new MissingToolError({ tool: MediaTool.Ffmpeg });
    if (failingSha256s.includes(label)) {
      throw new MediaToolFailedError({ tool: MediaTool.Ffmpeg, label, reason: 'exited with status 1' });
    }
    const produced = renditions.get(label);
    if (produced === undefined) return [];
    return Promise.all(
      produced.map(async ({ mime, content }, index) => {
        const path = join(directory, `rendition-${index + 1}`);
        await fileSystem.writeText({
          path,
          text: content,
          mode: RENDITION_MODE,
          disposition: WriteDisposition.Truncate,
          symlinkPolicy: SymlinkPolicy.Follow,
        });
        return { path, mime };
      }),
    );
  };
  return { preparer, calls, directories };
}
