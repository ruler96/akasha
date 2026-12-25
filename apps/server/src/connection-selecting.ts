import {
  AgentRole,
  DATABASE_TRUE,
  instantAfter,
  instantOf,
  SelectionOutcome,
  type Clock,
  type ConnectionBoxSelection,
  type ConnectionSelecting,
  type Random,
} from '@akasha/core';
import { APPROVAL_ROUTE_PREFIX, APPROVAL_TTL_SECONDS, MILLISECONDS_PER_SECOND } from './constants';
import {
  boxesOfSelection,
  generateApprovalId,
  isDiscoverableBox,
  isSelectedOwner,
  isWidening,
  type ConnectionSelectionStore,
} from './connection-selection';

export function connectionSelectingOf({
  selections,
  origin,
  clock,
  random,
}: {
  selections: ConnectionSelectionStore;
  origin: string;
  clock: Clock;
  random: Random;
}): ConnectionSelecting {
  async function requestApproval({
    ownerId,
    grantId,
    selection,
  }: {
    ownerId: string;
    grantId: string;
    selection: ConnectionBoxSelection;
  }): Promise<string> {
    const id = generateApprovalId({ random });
    await selections.createApproval({
      id,
      grantId,
      ownerId,
      selection,
      at: instantOf({ clock }),
      expiresAt: instantAfter({ clock, milliseconds: APPROVAL_TTL_SECONDS * MILLISECONDS_PER_SECOND }),
    });
    return `${origin}${APPROVAL_ROUTE_PREFIX}${id}`;
  }

  return {
    async select({ ownerId, grantId, selection, foundBoxes, role }) {
      const stored = await selections.findSelection({ grantId });
      const isOwner = role === AgentRole.Owner;
      const isLimitedOwner = isSelectedOwner({ role, selection: stored });
      const openBoxes = foundBoxes.filter((box) =>
        isLimitedOwner ? isDiscoverableBox({ box, selection: stored }) : isOwner || box.restricted !== DATABASE_TRUE,
      );
      const isUnknownToOwner = isOwner && !isLimitedOwner && openBoxes.length !== selection.boxes.length;
      if (isUnknownToOwner) return { outcome: SelectionOutcome.BoxNotFound };
      const openSlugs = openBoxes.map((box) => box.slug);
      const hiddenBoxes = selection.boxes.filter((slug) => !openSlugs.includes(slug));
      const grantedBoxes = boxesOfSelection({ selection: stored });
      const isOwnerWidening = isOwner && isWidening({ stored, selection });
      const boxesNeedingApproval = (isOwnerWidening ? selection.boxes : hiddenBoxes).filter((slug) => !grantedBoxes.includes(slug));
      if (!isOwnerWidening && boxesNeedingApproval.length === 0) {
        await selections.saveSelection({ grantId, ownerId, selection, at: instantOf({ clock }) });
        return { outcome: SelectionOutcome.Stored };
      }
      const approvalUrl = await requestApproval({ ownerId, grantId, selection });
      return { outcome: SelectionOutcome.ApprovalRequired, approvalUrl, boxesNeedingApproval };
    },
  };
}
