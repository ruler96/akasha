import { type BoxScope, type NewHandoff } from '@akasha/core';
import type { SqlStatement } from './types/sql-database.types';
import { rowScopeClauseSql } from './box-scope-sql';

const HANDOFF_COLUMNS = `h.id AS id, h.title AS title, h.goal AS goal, h.current_state AS currentState, h.decisions AS decisions,
  h.next_steps AS nextSteps, h.open_questions AS openQuestions, h.source_ids AS sourceIds, h.model AS model, h.target_hint AS targetHint,
  h.domain AS domain, h.sensitivity AS sensitivity, h.box_id AS boxId, h.injection_suspected AS injectionSuspected,
  h.created_at AS createdAt, b.slug AS boxSlug`;
const HANDOFF_FROM = 'FROM handoffs h JOIN boxes b ON b.id = h.box_id';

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

export function visibleHandoffsStatement({
  boxScope,
  beforeId,
  limit,
  since,
}: {
  boxScope: BoxScope;
  beforeId: number;
  limit: number;
  since: string;
}): SqlStatement {
  const visibility = rowScopeClauseSql({ boxScope, prefix: 'h.' });
  return {
    sql: `SELECT ${HANDOFF_COLUMNS}, (SELECT COUNT(*) FROM handoff_pickups p WHERE p.handoff_id = h.id) AS pickupCount ${HANDOFF_FROM}
      WHERE h.closed_at IS NULL AND h.created_at > ? AND h.id < ?${visibility.sql}
      ORDER BY h.id DESC LIMIT ?`,
    params: [since, beforeId, ...visibility.params, limit],
  };
}

export function visibleHandoffStatement({
  boxScope,
  handoffId,
  since,
}: {
  boxScope: BoxScope;
  handoffId: number;
  since: string;
}): SqlStatement {
  const visibility = rowScopeClauseSql({ boxScope, prefix: 'h.' });
  return {
    sql: `SELECT ${HANDOFF_COLUMNS} ${HANDOFF_FROM} WHERE h.id = ? AND h.closed_at IS NULL AND h.created_at > ?${visibility.sql}`,
    params: [handoffId, since, ...visibility.params],
  };
}

export function handoffSummaryStatement({ boxScope, since }: { boxScope: BoxScope; since: string }): SqlStatement {
  const visibility = rowScopeClauseSql({ boxScope, prefix: 'h.' });
  return {
    sql: `SELECT COUNT(*) AS open FROM handoffs h WHERE h.closed_at IS NULL AND h.created_at > ?${visibility.sql}`,
    params: [since, ...visibility.params],
  };
}

export function supersedeHandoffsStatement({ boxId, title, at }: { boxId: number; title: string; at: string }): SqlStatement {
  return {
    sql: 'UPDATE handoffs SET closed_at = ? WHERE box_id = ? AND title = ? AND closed_at IS NULL',
    params: [at, boxId, title],
  };
}

export function closeHandoffStatement({ boxScope, handoffId, at }: { boxScope: BoxScope; handoffId: number; at: string }): SqlStatement {
  const visibility = rowScopeClauseSql({ boxScope, prefix: '' });
  return {
    sql: `UPDATE handoffs SET closed_at = ? WHERE id = ? AND closed_at IS NULL${visibility.sql}`,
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

export function discardHandoffStatement({ handoffId }: { handoffId: number }): SqlStatement {
  return { sql: 'DELETE FROM handoffs WHERE id = ?', params: [handoffId] };
}

export function closedHandoffVisibleStatement({ boxScope, handoffId }: { boxScope: BoxScope; handoffId: number }): SqlStatement {
  const visibility = rowScopeClauseSql({ boxScope, prefix: 'h.' });
  return {
    sql: `SELECT h.id AS id ${HANDOFF_FROM} WHERE h.id = ? AND h.closed_at IS NOT NULL${visibility.sql}`,
    params: [handoffId, ...visibility.params],
  };
}
