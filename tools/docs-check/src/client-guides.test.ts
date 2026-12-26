import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SymlinkPolicy, Tool } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { CLIENT_GUIDES_DIRECTORY, MARKDOWN_EXTENSION, REPOSITORY_ROOT, TOOL_NAME_IN_CODE_PATTERN } from './constants';

const SERVER_TOOL_NAMES: string[] = Object.values(Tool);

const fileSystem = nodeFileSystemOf();

const guideFiles = (await fileSystem.listNames({ path: join(REPOSITORY_ROOT, CLIENT_GUIDES_DIRECTORY) })).filter((name) =>
  name.endsWith(MARKDOWN_EXTENSION),
);

describe('client guides', () => {
  it.each(guideFiles)('name only tools the server has in %s', async (name) => {
    const text = await fileSystem.readText({
      path: join(REPOSITORY_ROOT, CLIENT_GUIDES_DIRECTORY, name),
      symlinkPolicy: SymlinkPolicy.Follow,
    });
    const namesInCode = [...text.matchAll(TOOL_NAME_IN_CODE_PATTERN)]
      .map(([, toolName]) => toolName)
      .filter((toolName): toolName is string => toolName !== undefined);
    expect(namesInCode.filter((toolName) => !SERVER_TOOL_NAMES.includes(toolName))).toEqual([]);
  });
});
