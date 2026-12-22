import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Tool } from '@akasha/core';
import { CLIENT_GUIDES_DIRECTORY, MARKDOWN_EXTENSION, REPOSITORY_ROOT, TOOL_NAME_IN_CODE_PATTERN } from './constants';

const SERVER_TOOL_NAMES: string[] = Object.values(Tool);

const guideFiles = readdirSync(join(REPOSITORY_ROOT, CLIENT_GUIDES_DIRECTORY)).filter((name) => name.endsWith(MARKDOWN_EXTENSION));

describe('client guides', () => {
  it.each(guideFiles)('name only tools the server has in %s', (name) => {
    const text = readFileSync(join(REPOSITORY_ROOT, CLIENT_GUIDES_DIRECTORY, name), 'utf8');
    const namesInCode = [...text.matchAll(TOOL_NAME_IN_CODE_PATTERN)]
      .map(([, toolName]) => toolName)
      .filter((toolName): toolName is string => toolName !== undefined);
    expect(namesInCode.filter((toolName) => !SERVER_TOOL_NAMES.includes(toolName))).toEqual([]);
  });
});
