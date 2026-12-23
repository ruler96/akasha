import {
  AgentRole,
  ConnectionBoxMode,
  DATABASE_TRUE,
  type BoxRecord,
  type ConnectionBoxSelection,
  type Clock,
  type Random,
  systemClock,
} from '@akasha/core';
import { RpcTarget } from 'cloudflare:workers';
import { APPROVAL_ROUTE_PREFIX, APPROVAL_TTL_SECONDS, MILLISECONDS_PER_SECOND } from '../constants';
import { generateApprovalId } from '../connection-selection';
import { d1ConnectionSelectionStoreOf } from './d1-connection-selection-store';
import { instantAfter, instantOf } from '../time';

export enum SelectionOutcome {
  Stored = 'stored',
  ApprovalRequired = 'approval_required',
  BoxNotFound = 'box_not_found',
}

export type SelectionResult =
  | { outcome: SelectionOutcome.Stored }
  | { outcome: SelectionOutcome.BoxNotFound }
  | { outcome: SelectionOutcome.ApprovalRequired; approvalUrl: string; boxesNeedingApproval: string[] };

type ConnectionContext = { ownerId: string; grantId: string; directory: D1Database; origin: string; clock: Clock; random: Random };

function boxesOfSelection({ selection }: { selection: ConnectionBoxSelection | null }): string[] {
  if (selection === null) return [];
  return selection.boxes;
}

function isWidening({ stored, selection }: { stored: ConnectionBoxSelection | null; selection: ConnectionBoxSelection }): boolean {
  if (stored !== null && stored.mode === ConnectionBoxMode.All) return false;
  if (selection.mode === ConnectionBoxMode.All) return true;
  if (stored === null) return false;
  return selection.boxes.some((slug) => !stored.boxes.includes(slug));
}

export function isSelectedOwner({ role, selection }: { role: AgentRole; selection: ConnectionBoxSelection | null }): boolean {
  return role === AgentRole.Owner && selection !== null && selection.mode === ConnectionBoxMode.Selected;
}

// NB ADR 0009: a selected owner connection discovers only unrestricted, unarchived boxes and the ones it already holds; every other slug is treated like one that does not exist.
export function isDiscoverableBox({ box, selection }: { box: BoxRecord; selection: ConnectionBoxSelection | null }): boolean {
  const isOpen = box.restricted !== DATABASE_TRUE && box.archivedAt === null;
  return isOpen || boxesOfSelection({ selection }).includes(box.slug);
}

// NB ADR 0009: the only way a tool reads or writes the box selection of a connection; owner and grant are fixed at construction from the verified token, so a tool cannot name another connection.
export class ConnectionCapability extends RpcTarget {
  readonly #context: ConnectionContext;

  constructor(context: ConnectionContext) {
    super();
    this.#context = context;
  }

  selection(): Promise<ConnectionBoxSelection | null> {
    return d1ConnectionSelectionStoreOf({ directory: this.#context.directory }).findSelection({ grantId: this.#context.grantId });
  }

  async select({
    selection,
    foundBoxes,
    role,
  }: {
    selection: ConnectionBoxSelection;
    foundBoxes: BoxRecord[];
    role: AgentRole;
  }): Promise<SelectionResult> {
    const { directory, grantId, ownerId } = this.#context;
    const stored = await this.selection();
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
      await d1ConnectionSelectionStoreOf({ directory }).saveSelection({
        grantId,
        ownerId,
        selection,
        at: instantOf({ clock: this.#context.clock }),
      });
      return { outcome: SelectionOutcome.Stored };
    }
    return { outcome: SelectionOutcome.ApprovalRequired, approvalUrl: await this.#requestApproval({ selection }), boxesNeedingApproval };
  }

  async #requestApproval({ selection }: { selection: ConnectionBoxSelection }): Promise<string> {
    const { directory, grantId, ownerId, origin, clock, random } = this.#context;
    const id = generateApprovalId({ random });
    await d1ConnectionSelectionStoreOf({ directory }).createApproval({
      id,
      grantId,
      ownerId,
      selection,
      at: instantOf({ clock }),
      expiresAt: instantAfter({ clock, milliseconds: APPROVAL_TTL_SECONDS * MILLISECONDS_PER_SECOND }),
    });
    return `${origin}${APPROVAL_ROUTE_PREFIX}${id}`;
  }
}
