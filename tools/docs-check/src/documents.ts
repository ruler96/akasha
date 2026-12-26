import { FileEntryKind, SymlinkPolicy, type FileSystem } from '@akasha/core';
import { dirname, join, resolve } from 'node:path';
import {
  COMMAND_LINE_FLAG_PATTERN,
  INLINE_CODE_PATTERN,
  MARKDOWN_EXTENSION,
  MARKDOWN_FENCE,
  PACKAGE_MANIFEST_NAME,
  PLACEHOLDER_TARGET_MARKER,
  SECTION_HEADING_PREFIX,
  SKIPPED_DIRECTORY_NAMES,
  WORKSPACE_DIRECTORIES,
} from './constants';

const LINK_PATTERN = /\]\(([^)\s]+)\)/g;
const EXTERNAL_TARGET_PATTERN = /^[a-z][a-z0-9+.-]*:/i;
const ANCHOR_SEPARATOR = '#';
const HEADING_PATTERN = /^#{1,6} (.*)$/gm;
const HEADING_SLUG_DISALLOWED_PATTERN = /[^\p{L}\p{N}\s_-]/gu;
const WHITESPACE_PATTERN = /\s/g;

export async function markdownFilesOf({ fileSystem, directory }: { fileSystem: FileSystem; directory: string }): Promise<string[]> {
  const entries = await fileSystem.entriesOf({ path: directory });
  const filesPerEntry = await Promise.all(
    entries.map(async (entry) => {
      const path = join(directory, entry.name);
      if (entry.kind === FileEntryKind.Directory)
        return SKIPPED_DIRECTORY_NAMES.includes(entry.name) ? [] : markdownFilesOf({ fileSystem, directory: path });
      return entry.kind === FileEntryKind.File && entry.name.endsWith(MARKDOWN_EXTENSION) ? [path] : [];
    }),
  );
  return filesPerEntry.flat();
}

export function captureOf({ pattern, text }: { pattern: RegExp; text: string }): string | null {
  const match = pattern.exec(text);
  if (match === null) return null;
  const [, capture] = match;
  if (capture === undefined) return null;
  return capture;
}

export function capturesOf({ pattern, text }: { pattern: RegExp; text: string }): string[] {
  return [...text.matchAll(pattern)].flatMap(([, capture]) => (capture === undefined ? [] : [capture]));
}

function outsideCodeFencesOf({ text }: { text: string }): string {
  return text
    .split(MARKDOWN_FENCE)
    .filter((_part, index) => index % 2 === 0)
    .join('\n')
    .replace(INLINE_CODE_PATTERN, '');
}

export function firstCellOf({ line }: { line: string }): string {
  return line.split('|').slice(1, 2).join('');
}

export function mentionsWordOf({ text, word }: { text: string; word: string }): boolean {
  return new RegExp(`${escapedRegularExpressionOf({ text: word })}(?![\\w-])`).test(text);
}

function escapedRegularExpressionOf({ text }: { text: string }): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function flagsOf({ text }: { text: string }): string[] {
  return [...new Set(capturesOf({ pattern: COMMAND_LINE_FLAG_PATTERN, text }))];
}

export function headingSlugOf({ heading }: { heading: string }): string {
  return heading.toLowerCase().replace(HEADING_SLUG_DISALLOWED_PATTERN, '').trim().replace(WHITESPACE_PATTERN, '-');
}

export function headingSlugsOf({ text }: { text: string }): string[] {
  return capturesOf({ pattern: HEADING_PATTERN, text }).map((heading) => headingSlugOf({ heading }));
}

async function isBrokenTarget({
  fileSystem,
  file,
  text,
  target,
}: {
  fileSystem: FileSystem;
  file: string;
  text: string;
  target: string;
}): Promise<boolean> {
  const [path, anchor] = target.split(ANCHOR_SEPARATOR);
  const resolved = path === '' || path === undefined ? file : resolve(dirname(file), path);
  if (!(await fileSystem.existsOf({ path: resolved }))) return true;
  if (anchor === undefined || anchor === '') return false;
  const targetText =
    path === '' || path === undefined ? text : await fileSystem.readText({ path: resolved, symlinkPolicy: SymlinkPolicy.Follow });
  return !headingSlugsOf({ text: targetText }).includes(anchor);
}

export async function brokenLinksOf({ fileSystem, file, text }: { fileSystem: FileSystem; file: string; text: string }): Promise<string[]> {
  const targets = capturesOf({ pattern: LINK_PATTERN, text: outsideCodeFencesOf({ text }) })
    .filter((target) => !EXTERNAL_TARGET_PATTERN.test(target))
    .filter((target) => !target.includes(PLACEHOLDER_TARGET_MARKER));
  const brokenPerTarget = await Promise.all(
    targets.map(async (target) => ((await isBrokenTarget({ fileSystem, file, text, target })) ? [target] : [])),
  );
  return brokenPerTarget.flat();
}

export async function workspacePackageNamesOf({ fileSystem, root }: { fileSystem: FileSystem; root: string }): Promise<string[]> {
  const namesPerDirectory = await Promise.all(
    WORKSPACE_DIRECTORIES.map(async (directory) => {
      const entries = await fileSystem.entriesOf({ path: join(root, directory) });
      const names = await Promise.all(
        entries
          .filter((entry) => entry.kind === FileEntryKind.Directory)
          .map(async (entry) => {
            const manifestPath = join(root, directory, entry.name, PACKAGE_MANIFEST_NAME);
            if (!(await fileSystem.existsOf({ path: manifestPath }))) return [];
            const manifest: { name: string } = JSON.parse(
              await fileSystem.readText({ path: manifestPath, symlinkPolicy: SymlinkPolicy.Follow }),
            );
            return [manifest.name];
          }),
      );
      return names.flat();
    }),
  );
  return namesPerDirectory.flat();
}

export function sectionOf({ text, heading }: { text: string; heading: string }): string {
  const lines = text.split('\n');
  const start = lines.indexOf(heading);
  if (start === -1) throw new Error(`Missing section: ${heading}`);
  const following = lines.slice(start + 1).findIndex((line) => line.startsWith(SECTION_HEADING_PREFIX));
  const end = following === -1 ? lines.length : start + 1 + following;
  return lines.slice(start, end).join('\n');
}
