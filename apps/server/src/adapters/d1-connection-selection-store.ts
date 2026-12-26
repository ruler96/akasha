import { ConnectionBoxMode, type ConnectionBoxSelection, type GrantSelection } from '@akasha/core';
import { z } from 'zod';
import {
  type ApprovalApplication,
  type ApprovalInsert,
  type ApprovalRecord,
  type SelectionSave,
} from '../types/connection-selection.types';
import { type ConnectionSelectionStore } from '../connection-selection-port';

const SINGLE_CHANGE = 1;
const UNCONSUMED = 0;
const CONSUMED = 1;
const boxesSchema = z.array(z.string());
const selectionRowSchema = z.object({ mode: z.enum(ConnectionBoxMode), boxes: z.string() });
const grantSelectionRowSchema = selectionRowSchema.extend({ grant_id: z.string() });
const approvalRowSchema = selectionRowSchema.extend({ id: z.string(), grant_id: z.string(), owner_id: z.string() });
const UPSERT_SELECTION = `ON CONFLICT (grant_id) DO UPDATE SET mode = excluded.mode, boxes = excluded.boxes, updated_at = excluded.updated_at
  WHERE connection_boxes.owner_id = excluded.owner_id`;

function selectionOf({ row }: { row: z.infer<typeof selectionRowSchema> }): ConnectionBoxSelection {
  return { mode: row.mode, boxes: boxesSchema.parse(JSON.parse(row.boxes)) };
}

function consumeStatement({ directory, id, at }: { directory: D1Database; id: string; at: string }): D1PreparedStatement {
  return directory
    .prepare('UPDATE box_approvals SET consumed = ? WHERE id = ? AND consumed = ? AND expires_at > ?')
    .bind(CONSUMED, id, UNCONSUMED, at);
}

function isSingleChange({ result }: { result: D1Result | undefined }): boolean {
  return result !== undefined && result.meta.changes === SINGLE_CHANGE;
}

export function d1ConnectionSelectionStoreOf({ directory }: { directory: D1Database }): ConnectionSelectionStore {
  return {
    async findSelection({ grantId }: { grantId: string }): Promise<ConnectionBoxSelection | null> {
      const row = await directory.prepare('SELECT mode, boxes FROM connection_boxes WHERE grant_id = ?').bind(grantId).first();
      if (row === null) return null;
      return selectionOf({ row: selectionRowSchema.parse(row) });
    },
    async listSelections({ ownerId }: { ownerId: string }): Promise<GrantSelection[]> {
      const { results } = await directory
        .prepare('SELECT grant_id, mode, boxes FROM connection_boxes WHERE owner_id = ?')
        .bind(ownerId)
        .all();
      return results.map((result) => {
        const row = grantSelectionRowSchema.parse(result);
        return { grantId: row.grant_id, selection: selectionOf({ row }) };
      });
    },
    async saveSelection({ grantId, ownerId, selection, at }: SelectionSave): Promise<void> {
      await directory
        .prepare(
          `INSERT INTO connection_boxes (grant_id, owner_id, mode, boxes, answered_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) ${UPSERT_SELECTION}`,
        )
        .bind(grantId, ownerId, selection.mode, JSON.stringify(selection.boxes), at, at)
        .run();
    },
    async deleteSelection({ grantId }: { grantId: string }): Promise<void> {
      await directory.batch([
        directory.prepare('DELETE FROM connection_boxes WHERE grant_id = ?').bind(grantId),
        directory.prepare('DELETE FROM box_approvals WHERE grant_id = ?').bind(grantId),
      ]);
    },
    async createApproval({ id, grantId, ownerId, selection, at, expiresAt }: ApprovalInsert): Promise<void> {
      await directory.batch([
        directory.prepare('DELETE FROM box_approvals WHERE expires_at <= ? OR consumed = ?').bind(at, CONSUMED),
        directory
          .prepare('INSERT INTO box_approvals (id, grant_id, owner_id, mode, boxes, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .bind(id, grantId, ownerId, selection.mode, JSON.stringify(selection.boxes), at, expiresAt),
      ]);
    },
    async findOpenApproval({ id, at }: { id: string; at: string }): Promise<ApprovalRecord | null> {
      const row = await directory
        .prepare('SELECT id, grant_id, owner_id, mode, boxes FROM box_approvals WHERE id = ? AND consumed = ? AND expires_at > ?')
        .bind(id, UNCONSUMED, at)
        .first();
      if (row === null) return null;
      const parsed = approvalRowSchema.parse(row);
      return { id: parsed.id, grantId: parsed.grant_id, ownerId: parsed.owner_id, selection: selectionOf({ row: parsed }) };
    },
    async approveSelection({ approval, selection, at }: ApprovalApplication): Promise<boolean> {
      const results = await directory.batch([
        directory
          .prepare(
            `INSERT INTO connection_boxes (grant_id, owner_id, mode, boxes, answered_at, updated_at)
         SELECT grant_id, owner_id, ?, ?, ?, ? FROM box_approvals WHERE id = ? AND consumed = ? AND expires_at > ?
         ${UPSERT_SELECTION}`,
          )
          .bind(selection.mode, JSON.stringify(selection.boxes), at, at, approval.id, UNCONSUMED, at),
        consumeStatement({ directory, id: approval.id, at }),
      ]);
      return isSingleChange({ result: results[1] });
    },
    async consumeApproval({ approval, at }: { approval: ApprovalRecord; at: string }): Promise<boolean> {
      const [result] = await directory.batch([consumeStatement({ directory, id: approval.id, at })]);
      return isSingleChange({ result });
    },
  };
}
