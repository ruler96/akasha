import { FileEntryKind, type FileSystem } from '@akasha/core';
import { TEMPLATE_DIRECTORY_NAME } from './constants';
import { captureOf } from './documents';

const FEATURE_INDEX_ROW_PATTERN = /^\| \[[^\]]*\]\(([^/)]+)\/spec\.md\)/;
const EXPECTED_ROWS_PER_FOLDER = 1;

export async function featureFolderNamesOf({ fileSystem, directory }: { fileSystem: FileSystem; directory: string }): Promise<string[]> {
  const entries = await fileSystem.entriesOf({ path: directory });
  return entries
    .filter((entry) => entry.kind === FileEntryKind.Directory && entry.name !== TEMPLATE_DIRECTORY_NAME)
    .map((entry) => entry.name);
}

export function featureIndexFoldersOf({ text }: { text: string }): string[] {
  return text.split('\n').flatMap((line) => {
    const folder = captureOf({ pattern: FEATURE_INDEX_ROW_PATTERN, text: line });
    return folder === null ? [] : [folder];
  });
}

export function featureIndexProblemsOf({ folders, indexFolders }: { folders: string[]; indexFolders: string[] }): string[] {
  const folderProblems = folders.flatMap((folder) => {
    const rowCount = indexFolders.filter((indexFolder) => indexFolder === folder).length;
    return rowCount === EXPECTED_ROWS_PER_FOLDER ? [] : [`${folder} has ${rowCount} index rows, expected ${EXPECTED_ROWS_PER_FOLDER}`];
  });
  const rowProblems = indexFolders
    .filter((indexFolder) => !folders.includes(indexFolder))
    .map((indexFolder) => `index row ${indexFolder} has no folder`);
  return [...folderProblems, ...rowProblems];
}
