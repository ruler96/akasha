import { existsSync, readdirSync } from 'node:fs';
import { readFileSync } from 'node:fs';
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

export function markdownFilesOf({ directory }: { directory: string }): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return SKIPPED_DIRECTORY_NAMES.includes(entry.name) ? [] : markdownFilesOf({ directory: path });
    return entry.isFile() && entry.name.endsWith(MARKDOWN_EXTENSION) ? [path] : [];
  });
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

export function outsideCodeFencesOf({ text }: { text: string }): string {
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

function isBrokenTarget({ file, text, target }: { file: string; text: string; target: string }): boolean {
  const [path, anchor] = target.split(ANCHOR_SEPARATOR);
  const resolved = path === '' || path === undefined ? file : resolve(dirname(file), path);
  if (!existsSync(resolved)) return true;
  if (anchor === undefined || anchor === '') return false;
  const targetText = path === '' || path === undefined ? text : readFileSync(resolved, 'utf8');
  return !headingSlugsOf({ text: targetText }).includes(anchor);
}

export function brokenLinksOf({ file, text }: { file: string; text: string }): string[] {
  return capturesOf({ pattern: LINK_PATTERN, text: outsideCodeFencesOf({ text }) })
    .filter((target) => !EXTERNAL_TARGET_PATTERN.test(target))
    .filter((target) => !target.includes(PLACEHOLDER_TARGET_MARKER))
    .filter((target) => isBrokenTarget({ file, text, target }));
}

export function workspacePackageNamesOf({ root }: { root: string }): string[] {
  return WORKSPACE_DIRECTORIES.flatMap((directory) =>
    readdirSync(join(root, directory), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(root, directory, entry.name, PACKAGE_MANIFEST_NAME)))
      .map((entry) => {
        const manifest: { name: string } = JSON.parse(readFileSync(join(root, directory, entry.name, PACKAGE_MANIFEST_NAME), 'utf8'));
        return manifest.name;
      }),
  );
}

export function sectionOf({ text, heading }: { text: string; heading: string }): string {
  const lines = text.split('\n');
  const start = lines.indexOf(heading);
  if (start === -1) throw new Error(`Missing section: ${heading}`);
  const following = lines.slice(start + 1).findIndex((line) => line.startsWith(SECTION_HEADING_PREFIX));
  const end = following === -1 ? lines.length : start + 1 + following;
  return lines.slice(start, end).join('\n');
}
