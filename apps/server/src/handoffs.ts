import {
  assessIntake,
  DATABASE_TRUE,
  readableSourceStatement,
  type Domain,
  type GrantScope,
  type HandoffRecord,
  type IntakeAssessment,
  type ReadableSourceRow,
  type Sensitivity,
  type SqlDatabase,
} from '@akasha/core';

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

export function handoffAssessmentOf({
  text,
  title,
  domain,
  proposedSensitivity,
}: {
  text: string;
  title: string;
  domain: Domain;
  proposedSensitivity: Sensitivity;
}): IntakeAssessment {
  return assessIntake({ text, title, domain, proposedSensitivity });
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
};

export function handoffSummaryOf({ record }: { record: HandoffRecord }): HandoffSummaryView {
  return {
    id: record.id,
    title: record.title,
    boxSlug: record.boxSlug,
    model: record.model,
    targetHint: record.targetHint,
    sensitivity: record.sensitivity,
    injectionSuspected: record.injectionSuspected === DATABASE_TRUE,
    createdAt: record.createdAt,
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
