import { join, relative } from 'node:path';
import { SymlinkPolicy } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { describe, expect, it } from 'vitest';
import { cliCommandsOf, cliUsageText } from './cli-usage';
import {
  AGENTS_DOCUMENT,
  ARCHITECTURE_FILE,
  COMMAND_LINE_DOCUMENT,
  COMMAND_LINE_PREFIX,
  CONFIGURATION_HEADING,
  CONFIGURATION_TABLE_ROW_PREFIX,
  DECISION_RECORD_INDEX_FILE,
  DECISION_RECORDS_DIRECTORY,
  DOCUMENTED_NAME_PATTERN,
  ENVIRONMENT_NAME_PATTERN,
  REPOSITORY_ROOT,
  REQUIRED_GENERATED_BLOCKS,
  SERVER_ENVIRONMENT_FILE,
  TEMPLATE_DIRECTORY_NAME,
} from './constants';
import {
  brokenLinksOf,
  capturesOf,
  firstCellOf,
  flagsOf,
  markdownFilesOf,
  mentionsWordOf,
  sectionOf,
  workspacePackageNamesOf,
} from './documents';
import { decisionRecordNumbersOf, indexRowsOf, recordStatusOf } from './decision-records';
import { generatedBlockOpening, generatedBlocksIn, regenerate } from './markers';

const fileSystem = nodeFileSystemOf();

const documents = await Promise.all(
  (await markdownFilesOf({ fileSystem, directory: REPOSITORY_ROOT }))
    .filter((file) => !relative(REPOSITORY_ROOT, file).split('/').includes(TEMPLATE_DIRECTORY_NAME))
    .map(async (file) => ({
      path: relative(REPOSITORY_ROOT, file),
      file,
      text: await fileSystem.readText({ path: file, symlinkPolicy: SymlinkPolicy.Follow }),
    })),
);

const textOf = ({ path }: { path: string }): Promise<string> =>
  fileSystem.readText({ path: join(REPOSITORY_ROOT, path), symlinkPolicy: SymlinkPolicy.Follow });

const agentsText = await textOf({ path: AGENTS_DOCUMENT });
const indexText = await textOf({ path: DECISION_RECORD_INDEX_FILE });
const recordFiles = await fileSystem.listNames({ path: join(REPOSITORY_ROOT, DECISION_RECORDS_DIRECTORY) });
const commandLineText = await textOf({ path: COMMAND_LINE_DOCUMENT });

describe('generated blocks', () => {
  it('match what the code renders today; run pnpm docs:generate to refresh them', () => {
    const stale = documents
      .filter(({ text }) => generatedBlocksIn({ text }).length > 0)
      .filter(({ text }) => regenerate({ text }) !== text)
      .map(({ path }) => path);
    expect(stale).toEqual([]);
  });

  it.each(REQUIRED_GENERATED_BLOCKS)('keeps the $block block in $file', async ({ file, block }) => {
    expect(generatedBlocksIn({ text: await textOf({ path: file }) })).toContain(block);
  });
});

describe('agents layout', () => {
  it('names every workspace package', async () => {
    const missing = (await workspacePackageNamesOf({ fileSystem, root: REPOSITORY_ROOT })).filter(
      (name) => !mentionsWordOf({ text: agentsText, word: name }),
    );
    expect(missing).toEqual([]);
  });
});

describe('internal links', () => {
  it('resolve to files that exist', async () => {
    const broken = (
      await Promise.all(
        documents.map(async ({ path, file, text }) =>
          (await brokenLinksOf({ fileSystem, file, text })).map((target) => `${path} -> ${target}`),
        ),
      )
    ).flat();
    expect(broken).toEqual([]);
  });
});

describe('decision record index', () => {
  const rows = indexRowsOf({ text: indexText });

  it('lists every record file and no missing one', async () => {
    const numbers = await decisionRecordNumbersOf({ fileSystem, directory: join(REPOSITORY_ROOT, DECISION_RECORDS_DIRECTORY) });
    expect([...rows.map((row) => row.number)].sort()).toEqual([...numbers].sort());
  });

  it('has one record file and one index row per number', async () => {
    const numbers = await decisionRecordNumbersOf({ fileSystem, directory: join(REPOSITORY_ROOT, DECISION_RECORDS_DIRECTORY) });
    expect(new Set(numbers).size).toEqual(numbers.length);
    expect(new Set(rows.map((row) => row.number)).size).toEqual(rows.length);
  });

  it('states for each record the status its file states', async () => {
    const mismatched = (
      await Promise.all(
        rows.map(async ({ number, statusKind }) => {
          const name = recordFiles.find((candidate) => candidate.startsWith(`${number}-`));
          if (name === undefined) return [];
          const recordStatus = recordStatusOf({
            text: await fileSystem.readText({
              path: join(REPOSITORY_ROOT, DECISION_RECORDS_DIRECTORY, name),
              symlinkPolicy: SymlinkPolicy.Follow,
            }),
          });
          return recordStatus === statusKind ? [] : [`${number}: index ${statusKind}, file ${recordStatus}`];
        }),
      )
    ).flat();
    expect(mismatched).toEqual([]);
  });
});

describe('configuration', () => {
  it('documents exactly the environment names the server declares', async () => {
    const declared = [...(await textOf({ path: SERVER_ENVIRONMENT_FILE })).matchAll(ENVIRONMENT_NAME_PATTERN)].map(([, name]) => name);
    const section = sectionOf({ text: await textOf({ path: ARCHITECTURE_FILE }), heading: CONFIGURATION_HEADING });
    const documented = section
      .split('\n')
      .filter((line) => line.startsWith(CONFIGURATION_TABLE_ROW_PREFIX))
      .flatMap((line) => capturesOf({ pattern: DOCUMENTED_NAME_PATTERN, text: firstCellOf({ line }) }));
    expect([...new Set(documented)].sort()).toEqual([...new Set(declared)].sort());
  });
});

describe('command line', () => {
  it.each(cliCommandsOf({ usage: cliUsageText() }))('documents the %s command', (command) => {
    expect(mentionsWordOf({ text: commandLineText, word: `${COMMAND_LINE_PREFIX}${command}` })).toBe(true);
  });

  it('documents every flag the usage text declares', () => {
    const undocumented = flagsOf({ text: cliUsageText() }).filter((flag) => !mentionsWordOf({ text: commandLineText, word: flag }));
    expect(undocumented).toEqual([]);
  });
});
