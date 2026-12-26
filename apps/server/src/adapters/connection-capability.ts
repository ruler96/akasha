import {
  AgentRole,
  boxesOfSelection,
  DATABASE_TRUE,
  type BoxRecord,
  type Clock,
  type ConnectionBoxSelection,
  type Random,
} from '@akasha/core';
import { RpcTarget } from 'cloudflare:workers';
import { APPROVAL_ROUTE_PREFIX, APPROVAL_TTL_SECONDS, MILLISECONDS_PER_SECOND } from '../constants';
import { type ConnectionCapabilityPort } from '../types/capabilities.types';
import { generateApprovalId, isDiscoverableBox, isSelectedOwner, isWidening, SelectionOutcome } from '../connection-selection';
import { type ConnectionSelectionStore, type SelectionResult } from '../types/connection-selection.types';
import { instantAfter, instantOf } from '../time';

type ConnectionContext = {
  ownerId: string;
  grantId: string;
  connectionSelections: ConnectionSelectionStore;
  origin: string;
  clock: Clock;
  random: Random;
};

// NB ADR 0009: the only way a tool reads or writes the box selection of a connection; owner and grant are fixed at construction from the verified token, so a tool cannot name another connection.
export class ConnectionCapability extends RpcTarget implements ConnectionCapabilityPort {
  readonly #context: ConnectionContext;

  constructor(context: ConnectionContext) {
    super();
    this.#context = context;
  }

  selection(): Promise<ConnectionBoxSelection | null> {
    return this.#context.connectionSelections.findSelection({ grantId: this.#context.grantId });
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
    const { connectionSelections, grantId, ownerId } = this.#context;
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
      await connectionSelections.saveSelection({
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
    const { connectionSelections, grantId, ownerId, origin, clock, random } = this.#context;
    const id = generateApprovalId({ random });
    await connectionSelections.createApproval({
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
