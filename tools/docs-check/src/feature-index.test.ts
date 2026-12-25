import { readFileSync } from 'node:fs';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FEATURES_DIRECTORY, FEATURES_INDEX_FILE, REPOSITORY_ROOT } from './constants';
import { featureFolderNamesOf, featureIndexFoldersOf, featureIndexProblemsOf } from './feature-index';

const INDEX_HEADER = ['| Feature | Delivers | Status |', '| ------- | -------- | ------ |'];
const ALPHA_ROW = '| [Alpha](alpha/spec.md) | Alpha delivers | Building |';
const BETA_ROW = '| [Beta](beta/spec.md) | Beta delivers | Draft |';

describe('feature index', () => {
  it('reads the folder of each row and skips the other lines', () => {
    const text = [...INDEX_HEADER, ALPHA_ROW, BETA_ROW].join('\n');
    expect(featureIndexFoldersOf({ text })).toEqual(['alpha', 'beta']);
  });

  it('passes when each folder has exactly one row', () => {
    expect(featureIndexProblemsOf({ folders: ['alpha', 'beta'], indexFolders: ['alpha', 'beta'] })).toEqual([]);
  });

  it('reports a folder listed twice', () => {
    expect(featureIndexProblemsOf({ folders: ['alpha', 'beta'], indexFolders: ['alpha', 'alpha', 'beta'] })).toEqual([
      'alpha has 2 index rows, expected 1',
    ]);
  });

  it('reports a row whose folder is missing', () => {
    expect(featureIndexProblemsOf({ folders: ['alpha'], indexFolders: ['alpha', 'gamma'] })).toEqual(['index row gamma has no folder']);
  });

  it('reports a folder with no row', () => {
    expect(featureIndexProblemsOf({ folders: ['alpha', 'beta'], indexFolders: ['alpha'] })).toEqual(['beta has 0 index rows, expected 1']);
  });
});

describe('feature index in the repository', () => {
  it('has exactly one row per feature folder and no row without a folder', async () => {
    const folders = await featureFolderNamesOf({ fileSystem: nodeFileSystemOf(), directory: join(REPOSITORY_ROOT, FEATURES_DIRECTORY) });
    const indexText = readFileSync(join(REPOSITORY_ROOT, FEATURES_INDEX_FILE), 'utf8');
    expect(featureIndexProblemsOf({ folders, indexFolders: featureIndexFoldersOf({ text: indexText }) })).toEqual([]);
  });
});
