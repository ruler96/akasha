import {
  heldFloorOf,
  MediaJobStatus,
  type AttentionMediaJob,
  type BoxRecord,
  type BoxRepository,
  type GrantScope,
  type IntakeRepository,
  type MediaJobRepository,
  type Sensitivity,
} from '@akasha/core';
import { MEDIA_HOLD_MISSING_MESSAGE } from './constants';
import { fittingBoxOf } from './source-intake';

export type MediaHold = { currentBox: string; floor: Sensitivity; suggestedBox: string | null };

export async function mediaHoldOf({
  intakeRepository,
  mediaJobRepository,
  scope,
  item,
  boxRepository,
}: {
  intakeRepository: IntakeRepository;
  mediaJobRepository: MediaJobRepository;
  scope: GrantScope;
  boxRepository: BoxRepository;
  item: AttentionMediaJob;
}): Promise<MediaHold | null> {
  if (item.status !== MediaJobStatus.Held) return null;
  const held = (await mediaJobRepository.heldMediaJobs({ sourceIds: [item.sourceId] })).find((row) => row.sha256 === item.sha256);
  const current = await intakeRepository.sourceTextOf({ sourceId: item.sourceId });
  if (held === undefined || current === null) throw new Error(MEDIA_HOLD_MISSING_MESSAGE);
  if (held.heldText === null) return null;
  const floor = heldFloorOf({ current, extracted: held.heldText });
  const boxes = await boxRepository.visibleBoxes({ scope });
  const fitting = fittingBoxOf({ domain: current.domain, sensitivity: floor, boxes });
  return { currentBox: current.boxSlug, floor, suggestedBox: fitting === null ? null : fitting.slug };
}
