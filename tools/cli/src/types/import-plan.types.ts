import type { PreparedItem } from '../import-plan';

export type PlanProblem = { lineNumber: number; reason: unknown };

export type NumberedLine = { content: string; number: number };

export type LineOutcome = { prepared: PreparedItem | null; problem: PlanProblem | null };
