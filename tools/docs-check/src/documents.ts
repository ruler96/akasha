import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  COMMAND_LINE_FLAG_PATTERN,
  INLINE_CODE_PATTERN,
  MARKDOWN_EXTENSION,
  MARKDOWN_FENCE,
  PLACEHOLDER_TARGET_MARKER,
  SECTION_HEADING_PREFIX,
  SKIPPED_DIRECTORY_NAMES,
} from './constants';

const LINK_PATTERN = /\]\(([^)\s]+)\)/g;
const EXTERNAL_TARGET_PATTERN = /^([a-z][a-z0-9+.-]*:|#)/i;
const ANCHOR_PATTERN = /#.*$/;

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

export function brokenLinksOf({ file, text }: { file: string; text: string }): string[] {
  return capturesOf({ pattern: LINK_PATTERN, text: outsideCodeFencesOf({ text }) })
    .filter((target) => !EXTERNAL_TARGET_PATTERN.test(target))
    .filter((target) => !target.includes(PLACEHOLDER_TARGET_MARKER))
    .map((target) => target.replace(ANCHOR_PATTERN, ''))
    .filter((path) => path !== '')
    .filter((path) => !existsSync(resolve(dirname(file), path)));
}

export function sectionOf({ text, heading }: { text: string; heading: string }): string {
  const lines = text.split('\n');
  const start = lines.indexOf(heading);
  if (start === -1) throw new Error(`Missing section: ${heading}`);
  const following = lines.slice(start + 1).findIndex((line) => line.startsWith(SECTION_HEADING_PREFIX));
  const end = following === -1 ? lines.length : start + 1 + following;
  return lines.slice(start, end).join('\n');
}
