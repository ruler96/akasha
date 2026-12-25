import { readFileSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { markdownFilesOf } from './documents';
import { generatedBlocksIn, regenerate } from './markers';

export function regeneratedDocumentsOf({ directory }: { directory: string }): string[] {
  return markdownFilesOf({ directory }).flatMap((file) => {
    const text = readFileSync(file, 'utf8');
    if (generatedBlocksIn({ text }).length === 0) return [];
    const regenerated = regenerate({ text });
    if (regenerated === text) return [];
    writeFileSync(file, regenerated);
    return [relative(directory, file)];
  });
}

export function regenerationReportOf({ regeneratedFiles }: { regeneratedFiles: string[] }): string {
  return regeneratedFiles.length === 0 ? 'generated blocks are current\n' : `regenerated ${regeneratedFiles.join(', ')}\n`;
}
