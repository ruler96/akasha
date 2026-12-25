import type { FileSystem } from '@akasha/core';
import { DECISION_RECORD_TEMPLATE_NAME } from './constants';
import { captureOf } from './documents';

const RECORD_FILE_PATTERN = /^(\d{4})-.+\.md$/;
const INDEX_ROW_PATTERN = /^\| \[(\d{4})\]\(/;
const STATUS_KIND_PATTERN = /^(\w+)/;
const STATUS_LINE_PREFIX = '- Status: ';
const INDEX_STATUS_CELL = 3;

export type DecisionRecordIndexRow = { number: string; statusKind: string };

export async function decisionRecordNumbersOf({ fileSystem, directory }: { fileSystem: FileSystem; directory: string }): Promise<string[]> {
  const names = await fileSystem.listNames({ path: directory });
  return names.flatMap((name) => {
    const number = captureOf({ pattern: RECORD_FILE_PATTERN, text: name });
    if (number === null || name === DECISION_RECORD_TEMPLATE_NAME) return [];
    return [number];
  });
}

export function statusKindOf({ status }: { status: string }): string {
  const kind = captureOf({ pattern: STATUS_KIND_PATTERN, text: status.trim() });
  if (kind === null) throw new Error(`Unreadable decision status: ${status}`);
  return kind;
}

export function indexRowsOf({ text }: { text: string }): DecisionRecordIndexRow[] {
  return text.split('\n').flatMap((line) => {
    const number = captureOf({ pattern: INDEX_ROW_PATTERN, text: line });
    if (number === null) return [];
    const status = line.split('|')[INDEX_STATUS_CELL];
    if (status === undefined) throw new Error(`Index row without a status: ${line}`);
    return [{ number, statusKind: statusKindOf({ status }) }];
  });
}

export function recordStatusOf({ text }: { text: string }): string {
  const line = text.split('\n').find((candidate) => candidate.startsWith(STATUS_LINE_PREFIX));
  if (line === undefined) throw new Error('Decision record has no status line');
  return statusKindOf({ status: line.slice(STATUS_LINE_PREFIX.length) });
}
