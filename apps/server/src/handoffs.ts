import {
  DATABASE_TRUE,
  MILLISECONDS_PER_HOUR,
  readableSourceStatement,
  type GrantScope,
  type HandoffRecord,
  type ReadableSourceRow,
  type Sensitivity,
  type SqlDatabase,
  HANDOFF_LIFETIME_DAYS,
  MILLISECONDS_PER_DAY,
  type Clock,
} from '@akasha/core';
import { HANDOFF_AGE_UNIT } from './constants';
import { instantBefore } from './time';

export type HandoffListRecord = HandoffRecord & { pickupCount: number };

export type HandoffView = {
  id: number;
  title: string;
  goal: string;
  currentState: string;
  decisions: string[];
  nextSteps: string[];
  openQuestions: string[];
  model: string;
  targetHint: string | null;
  boxSlug: string;
  sensitivity: string;
  injectionSuspected: boolean;
  createdAt: string;
};

export function handoffTextOf({
  goal,
  currentState,
  decisions,
  nextSteps,
  openQuestions,
}: {
  goal: string;
  currentState: string;
  decisions: string[];
  nextSteps: string[];
  openQuestions: string[];
}): string {
  return [goal, currentState, ...decisions, ...nextSteps, ...openQuestions].join('\n');
}

export function handoffFitMessage({ sensitivity, boxSlug }: { sensitivity: Sensitivity; boxSlug: string }): string {
  return `The handoff needs sensitivity ${sensitivity}, which does not fit box ${boxSlug}`;
}

export function handoffViewOf({ record }: { record: HandoffRecord }): HandoffView {
  return {
    id: record.id,
    title: record.title,
    goal: record.goal,
    currentState: record.currentState,
    decisions: JSON.parse(record.decisions) as string[],
    nextSteps: JSON.parse(record.nextSteps) as string[],
    openQuestions: JSON.parse(record.openQuestions) as string[],
    model: record.model,
    targetHint: record.targetHint,
    boxSlug: record.boxSlug,
    sensitivity: record.sensitivity,
    injectionSuspected: record.injectionSuspected === DATABASE_TRUE,
    createdAt: record.createdAt,
  };
}

export type HandoffSummaryView = {
  id: number;
  title: string;
  boxSlug: string;
  model: string;
  targetHint: string | null;
  sensitivity: string;
  injectionSuspected: boolean;
  createdAt: string;
  pickupCount: number;
};

export function handoffSummaryOf({ record }: { record: HandoffListRecord }): HandoffSummaryView {
  return {
    id: record.id,
    title: record.title,
    boxSlug: record.boxSlug,
    model: record.model,
    targetHint: record.targetHint,
    sensitivity: record.sensitivity,
    injectionSuspected: record.injectionSuspected === DATABASE_TRUE,
    createdAt: record.createdAt,
    pickupCount: record.pickupCount,
  };
}

export async function readableSourcesOf({
  database,
  scope,
  sourceIds,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  sourceIds: string[];
}): Promise<ReadableSourceRow[]> {
  const rows = await Promise.all(
    sourceIds.map((sourceId) => database.first<ReadableSourceRow>(readableSourceStatement({ scope, sourceId }))),
  );
  return rows.filter((row): row is ReadableSourceRow => row !== null);
}

export function handoffBriefLineOf({ newest, now }: { newest: HandoffBriefItem | null; now: string }): string | null {
  if (newest === null) return null;
  const hoursAgo = Math.floor((Date.parse(now) - Date.parse(newest.createdAt)) / MILLISECONDS_PER_HOUR);
  return `open handoff from ${newest.model} ${hoursAgo} ${HANDOFF_AGE_UNIT}: ${newest.title}`;
}

export type HandoffBriefItem = { title: string; model: string; createdAt: string };

export function handoffLiveSinceOf({ clock }: { clock: Clock }): string {
  return instantBefore({ clock, milliseconds: HANDOFF_LIFETIME_DAYS * MILLISECONDS_PER_DAY });
}
