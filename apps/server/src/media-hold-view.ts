import {
  heldFloorOf,
  MediaJobStatus,
  visibleBoxesStatement,
  type AttentionMediaJob,
  type BoxRecord,
  type GrantScope,
  type MediaJobRepository,
  type Sensitivity,
  type IntakeRepository,
  type SqlDatabase,
} from '@akasha/core';
import { MEDIA_HOLD_MISSING_MESSAGE } from './constants';
import { fittingBoxOf } from './source-intake';

export type MediaHold = { currentBox: string; floor: Sensitivity; suggestedBox: string | null };

export async function mediaHoldOf({
  database,
  intakeRepository,
  mediaJobRepository,
  scope,
  item,
}: {
  database: SqlDatabase;
  intakeRepository: IntakeRepository;
  mediaJobRepository: MediaJobRepository;
  scope: GrantScope;
  item: AttentionMediaJob;
}): Promise<MediaHold | null> {
  if (item.status !== MediaJobStatus.Held) return null;
  const held = (await mediaJobRepository.heldMediaJobs({ sourceIds: [item.sourceId] })).find((row) => row.sha256 === item.sha256);
  const current = await intakeRepository.sourceTextOf({ sourceId: item.sourceId });
  if (held === undefined || current === null) throw new Error(MEDIA_HOLD_MISSING_MESSAGE);
  if (held.heldText === null) return null;
  const floor = heldFloorOf({ current, extracted: held.heldText });
  const boxes = await database.all<BoxRecord>(visibleBoxesStatement({ scope }));
  const fitting = fittingBoxOf({ domain: current.domain, sensitivity: floor, boxes });
  return { currentBox: current.boxSlug, floor, suggestedBox: fitting === null ? null : fitting.slug };
}
