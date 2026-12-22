import {
  heldFloorOf,
  heldMediaJobsStatement,
  MediaJobStatus,
  sourceTextStatement,
  visibleBoxesStatement,
  type AttentionMediaJob,
  type BoxRecord,
  type GrantScope,
  type Sensitivity,
  type SourceTextRow,
  type SqlDatabase,
} from '@akasha/core';
import { MEDIA_HOLD_MISSING_MESSAGE } from './constants';
import { fittingBoxOf } from './source-intake';

export type MediaHold = { currentBox: string; floor: Sensitivity; suggestedBox: string | null };

type HeldMediaRow = { sourceId: string; sha256: string; attempts: number; heldText: string | null; heldDecision: string | null };

export async function mediaHoldOf({
  database,
  scope,
  item,
}: {
  database: SqlDatabase;
  scope: GrantScope;
  item: AttentionMediaJob;
}): Promise<MediaHold | null> {
  if (item.status !== MediaJobStatus.Held) return null;
  const held = (await database.all<HeldMediaRow>(heldMediaJobsStatement({ sourceIds: [item.sourceId] }))).find(
    (row) => row.sha256 === item.sha256,
  );
  const current = await database.first<SourceTextRow>(sourceTextStatement({ sourceId: item.sourceId }));
  if (held === undefined || current === null) throw new Error(MEDIA_HOLD_MISSING_MESSAGE);
  if (held.heldText === null) return null;
  const floor = heldFloorOf({ current, extracted: held.heldText });
  const boxes = await database.all<BoxRecord>(visibleBoxesStatement({ scope }));
  const fitting = fittingBoxOf({ domain: current.domain, sensitivity: floor, boxes });
  return { currentBox: current.boxSlug, floor, suggestedBox: fitting === null ? null : fitting.slug };
}
