import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MediaToolFailedError, MissingToolError, type MediaPreparer, MediaTool } from './media-preparer';

export type FakeRendition = { mime: string; content: string };

export type FakeMediaPreparer = { preparer: MediaPreparer; calls: string[]; directories: string[] };

export function createFakeMediaPreparer({
  renditions,
  failingSha256s = [],
  isToolMissing = false,
}: {
  renditions: Map<string, FakeRendition[]>;
  failingSha256s?: string[];
  isToolMissing?: boolean;
}): FakeMediaPreparer {
  const calls: string[] = [];
  const directories: string[] = [];
  const preparer: MediaPreparer = async ({ file, directory }) => {
    calls.push(file.sha256);
    directories.push(directory);
    if (isToolMissing) throw new MissingToolError({ tool: MediaTool.Ffmpeg });
    if (failingSha256s.includes(file.sha256)) {
      throw new MediaToolFailedError({ tool: MediaTool.Ffmpeg, sha256: file.sha256, reason: 'exited with status 1' });
    }
    const produced = renditions.get(file.sha256);
    if (produced === undefined) return [];
    return Promise.all(
      produced.map(async ({ mime, content }, index) => {
        const path = join(directory, `rendition-${index + 1}`);
        await writeFile(path, content);
        return { path, mime };
      }),
    );
  };
  return { preparer, calls, directories };
}
