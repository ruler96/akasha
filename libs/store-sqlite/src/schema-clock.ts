import type { Clock } from '@akasha/core';

export const SCHEMA_NOW_TOKEN = '__SCHEMA_NOW__';
const SCHEMA_TIMESTAMP_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function schemaTimestampOf({ clock }: { clock: Clock }): string {
  const timestamp = new Date(clock.now()).toISOString();
  if (!SCHEMA_TIMESTAMP_PATTERN.test(timestamp)) throw new Error(`the schema clock is not an ISO timestamp: ${timestamp}`);
  return timestamp;
}

export function resolveSchemaSql({ statements, clock }: { statements: string; clock: Clock }): string {
  const occurrences = statements.split(SCHEMA_NOW_TOKEN).length - 1;
  if (occurrences === 0) return statements;
  if (occurrences !== 1) throw new Error(`a schema entry carries the clock token ${occurrences} times, expected once`);
  return statements.replace(SCHEMA_NOW_TOKEN, schemaTimestampOf({ clock }));
}
