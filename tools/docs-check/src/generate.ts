import { readFileSync, writeFileSync } from 'node:fs';
import { relative } from 'node:path';
import { REPOSITORY_ROOT } from './constants';
import { markdownFilesOf } from './documents';
import { generatedBlocksIn, regenerate } from './markers';

const regeneratedFiles = markdownFilesOf({ directory: REPOSITORY_ROOT }).flatMap((file) => {
  const text = readFileSync(file, 'utf8');
  if (generatedBlocksIn({ text }).length === 0) return [];
  const regenerated = regenerate({ text });
  if (regenerated === text) return [];
  writeFileSync(file, regenerated);
  return [relative(REPOSITORY_ROOT, file)];
});

process.stdout.write(regeneratedFiles.length === 0 ? 'generated blocks are current\n' : `regenerated ${regeneratedFiles.join(', ')}\n`);
