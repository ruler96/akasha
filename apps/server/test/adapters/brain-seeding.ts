import type { SqlDatabase, SqlStatement } from '@akasha/store-sqlite';
import type { BrainSeedingPort } from '../brain-seeding-port';

export function sqlBrainSeedingOf({ database }: { database: SqlDatabase }): BrainSeedingPort {
  return {
    seed: ({ seed }) =>
      database.transaction([
        ...seed.entityIds.map(({ id, createdAt }): SqlStatement => ({
          sql: 'INSERT INTO entities_unified (id, created_at) VALUES (?, ?)',
          params: [id, createdAt],
        })),
        ...seed.names.map((name): SqlStatement => ({
          sql: `INSERT OR IGNORE INTO entity_names (entity_id, name, normalized_name, kind, origin_source_id, created_at, domain, sensitivity, box_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          params: [
            name.entityId,
            name.name,
            name.normalizedName,
            name.kind,
            name.originSourceId,
            name.createdAt,
            name.domain,
            name.sensitivity,
            name.boxId,
          ],
        })),
        ...seed.aliases.map((alias): SqlStatement => ({
          sql: 'INSERT INTO entity_aliases_unified (normalized_alias, alias, entity_id, domain, sensitivity, box_id, origin_source_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
          params: [alias.normalizedAlias, alias.alias, alias.entityId, alias.domain, alias.sensitivity, alias.boxId, alias.originSourceId],
        })),
        ...seed.facts.map((fact): SqlStatement => ({
          sql: `INSERT INTO facts_unified (id, subject_entity_id, predicate, object_text, object_entity_id, valid_from, valid_to, superseded_by, confidence, origin_model, status, source_id, evidence_id, domain, sensitivity, box_id)
        VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 1, ?, ?, ?, NULL, ?, ?, ?)`,
          params: [
            fact.id,
            fact.subjectEntityId,
            fact.predicate,
            fact.objectText,
            fact.validFrom,
            fact.validTo,
            fact.supersededBy,
            fact.model,
            fact.status,
            fact.sourceId,
            fact.domain,
            fact.sensitivity,
            fact.boxId,
          ],
        })),
        ...seed.searchEntries.map((entry): SqlStatement => ({
          sql: 'INSERT INTO search_index (text, kind, reference, source_id, domain, sensitivity, box_id) VALUES (?, ?, ?, ?, ?, ?, ?)',
          params: [entry.text, entry.kind, entry.reference, entry.sourceId, entry.domain, entry.sensitivity, entry.boxId],
        })),
        ...seed.commitments.map((commitment): SqlStatement => ({
          sql: `INSERT INTO commitments_unified (id, owner_entity_id, description, due_date, status, source_id, evidence_id, domain, sensitivity, box_id)
      VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
          params: [
            commitment.id,
            commitment.ownerEntityId,
            commitment.description,
            commitment.dueDate,
            commitment.status,
            commitment.sourceId,
            commitment.domain,
            commitment.sensitivity,
            commitment.boxId,
          ],
        })),
        ...seed.handoffs.map((handoff): SqlStatement => ({
          sql: `INSERT INTO handoffs (id, title, goal, current_state, decisions, next_steps, open_questions, source_ids, model, target_hint,
        domain, sensitivity, box_id, injection_suspected, created_at, closed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 0, ?, NULL)`,
          params: [
            handoff.id,
            handoff.title,
            handoff.goal,
            handoff.currentState,
            JSON.stringify(handoff.decisions),
            JSON.stringify(handoff.nextSteps),
            JSON.stringify(handoff.openQuestions),
            JSON.stringify(handoff.sourceIds),
            handoff.model,
            handoff.domain,
            handoff.sensitivity,
            handoff.boxId,
            handoff.createdAt,
          ],
        })),
        ...seed.handoffPickups.map((pickup): SqlStatement => ({
          sql: 'INSERT INTO handoff_pickups (id, handoff_id, model, picked_up_at) VALUES (?, ?, ?, ?)',
          params: [pickup.id, pickup.handoffId, pickup.model, pickup.pickedUpAt],
        })),
      ]),
  };
}
