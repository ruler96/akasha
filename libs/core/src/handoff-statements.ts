import type { GrantScope } from './boxes';
import type { Domain, Sensitivity } from './contract';
import { HANDOFF_LIFETIME_DAYS } from './constants';
import { scopeCondition } from './graph-queries';
import type { SqlStatement } from './sql-database';

export type HandoffRecord = {
  id: number;
  title: string;
  goal: string;
  currentState: string;
  decisions: string;
  nextSteps: string;
  openQuestions: string;
  sourceIds: string;
  model: string;
  targetHint: string | null;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  injectionSuspected: number;
  createdAt: string;
  boxSlug: string;
};

export type HandoffPickupRecord = { model: string; pickedUpAt: string };

export type NewHandoff = {
  title: string;
  goal: string;
  currentState: string;
  decisions: string;
  nextSteps: string;
  openQuestions: string;
  sourceIds: string;
  model: string;
  targetHint: string | null;
  domain: Domain;
  sensitivity: Sensitivity;
  boxId: number;
  injectionSuspected: number;
  createdAt: string;
};

export type HandoffSummary = { open: number };

const HANDOFF_COLUMNS = `h.id AS id, h.title AS title, h.goal AS goal, h.current_state AS currentState, h.decisions AS decisions,
  h.next_steps AS nextSteps, h.open_questions AS openQuestions, h.source_ids AS sourceIds, h.model AS model, h.target_hint AS targetHint,
  h.domain AS domain, h.sensitivity AS sensitivity, h.box_id AS boxId, h.injection_suspected AS injectionSuspected,
  h.created_at AS createdAt, b.slug AS boxSlug`;
const HANDOFF_FROM = 'FROM handoffs h JOIN boxes b ON b.id = h.box_id';

function liveHandoffOf({ alias }: { alias: string }): SqlStatement {
  return {
    sql: `${alias}.closed_at IS NULL AND ${alias}.created_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)`,
    params: [`-${HANDOFF_LIFETIME_DAYS} days`],
  };
}

export function insertHandoffStatement(handoff: NewHandoff): SqlStatement {
  return {
    sql: `INSERT INTO handoffs (title, goal, current_state, decisions, next_steps, open_questions, source_ids, model, target_hint,
        domain, sensitivity, box_id, injection_suspected, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    params: [
      handoff.title,
      handoff.goal,
      handoff.currentState,
      handoff.decisions,
      handoff.nextSteps,
      handoff.openQuestions,
      handoff.sourceIds,
      handoff.model,
      handoff.targetHint,
      handoff.domain,
      handoff.sensitivity,
      handoff.boxId,
      handoff.injectionSuspected,
      handoff.createdAt,
    ],
  };
}

export function visibleHandoffsStatement({ scope, beforeId, limit }: { scope: GrantScope; beforeId: number; limit: number }): SqlStatement {
  const visibility = scopeCondition({ scope, prefix: 'h.' });
  const live = liveHandoffOf({ alias: 'h' });
  return {
    sql: `SELECT ${HANDOFF_COLUMNS}, (SELECT COUNT(*) FROM handoff_pickups p WHERE p.handoff_id = h.id) AS pickupCount ${HANDOFF_FROM}
      WHERE ${live.sql} AND h.id < ? AND ${visibility.sql}
      ORDER BY h.id DESC LIMIT ?`,
    params: [...live.params, beforeId, ...visibility.params, limit],
  };
}

export function visibleHandoffStatement({ scope, handoffId }: { scope: GrantScope; handoffId: number }): SqlStatement {
  const visibility = scopeCondition({ scope, prefix: 'h.' });
  const live = liveHandoffOf({ alias: 'h' });
  return {
    sql: `SELECT ${HANDOFF_COLUMNS} ${HANDOFF_FROM} WHERE h.id = ? AND ${live.sql} AND ${visibility.sql}`,
    params: [handoffId, ...live.params, ...visibility.params],
  };
}

export function handoffSummaryStatement({ scope }: { scope: GrantScope }): SqlStatement {
  const visibility = scopeCondition({ scope, prefix: 'h.' });
  const live = liveHandoffOf({ alias: 'h' });
  return {
    sql: `SELECT COUNT(*) AS open FROM handoffs h WHERE ${live.sql} AND ${visibility.sql}`,
    params: [...live.params, ...visibility.params],
  };
}

export function supersedeHandoffsStatement({ boxId, title, at }: { boxId: number; title: string; at: string }): SqlStatement {
  return {
    sql: 'UPDATE handoffs SET closed_at = ? WHERE box_id = ? AND title = ? AND closed_at IS NULL',
    params: [at, boxId, title],
  };
}

export function closeHandoffStatement({ scope, handoffId, at }: { scope: GrantScope; handoffId: number; at: string }): SqlStatement {
  const visibility = scopeCondition({ scope, prefix: '' });
  return {
    sql: `UPDATE handoffs SET closed_at = ? WHERE id = ? AND closed_at IS NULL AND ${visibility.sql}`,
    params: [at, handoffId, ...visibility.params],
  };
}

export function recordPickupStatements({
  handoffId,
  model,
  at,
  keep,
}: {
  handoffId: number;
  model: string;
  at: string;
  keep: number;
}): SqlStatement[] {
  return [
    { sql: 'INSERT INTO handoff_pickups (handoff_id, model, picked_up_at) VALUES (?, ?, ?)', params: [handoffId, model, at] },
    {
      sql: `DELETE FROM handoff_pickups WHERE handoff_id = ? AND id NOT IN
        (SELECT id FROM handoff_pickups WHERE handoff_id = ? ORDER BY id DESC LIMIT ?)`,
      params: [handoffId, handoffId, keep],
    },
  ];
}

export function handoffPickupsStatement({ handoffId }: { handoffId: number }): SqlStatement {
  return {
    sql: 'SELECT model, picked_up_at AS pickedUpAt FROM handoff_pickups WHERE handoff_id = ? ORDER BY id',
    params: [handoffId],
  };
}
