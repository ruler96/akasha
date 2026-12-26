import { FILE_MODE, SymlinkPolicy, WriteDisposition, type FileSystem } from '@akasha/core';
import { relative } from 'node:path';
import { markdownFilesOf } from './documents';
import { generatedBlocksIn, regenerate } from './markers';

export async function regeneratedDocumentsOf({ fileSystem, directory }: { fileSystem: FileSystem; directory: string }): Promise<string[]> {
  const files = await markdownFilesOf({ fileSystem, directory });
  const regeneratedPerFile = await Promise.all(
    files.map(async (file) => {
      const text = await fileSystem.readText({ path: file, symlinkPolicy: SymlinkPolicy.Follow });
      if (generatedBlocksIn({ text }).length === 0) return [];
      const regenerated = regenerate({ text });
      if (regenerated === text) return [];
      await fileSystem.writeText({
        path: file,
        text: regenerated,
        mode: FILE_MODE,
        disposition: WriteDisposition.Truncate,
        symlinkPolicy: SymlinkPolicy.Follow,
      });
      return [relative(directory, file)];
    }),
  );
  return regeneratedPerFile.flat();
}

export function regenerationReportOf({ regeneratedFiles }: { regeneratedFiles: string[] }): string {
  return regeneratedFiles.length === 0 ? 'generated blocks are current\n' : `regenerated ${regeneratedFiles.join(', ')}\n`;
}
