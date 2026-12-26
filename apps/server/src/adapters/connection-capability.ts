import { generateApprovalId, type Clock, type ConnectionBoxSelection, type Random } from '@akasha/core';
import { RpcTarget } from 'cloudflare:workers';
import { APPROVAL_ROUTE_PREFIX, APPROVAL_TTL_SECONDS, MILLISECONDS_PER_SECOND } from '../constants';
import { type ConnectionCapabilityPort } from '../types/capabilities.types';
import { type ConnectionSelectionStore } from '../types/connection-selection.types';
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

  async save({ selection }: { selection: ConnectionBoxSelection }): Promise<void> {
    const { connectionSelections, grantId, ownerId, clock } = this.#context;
    await connectionSelections.saveSelection({ grantId, ownerId, selection, at: instantOf({ clock }) });
  }

  async requestApproval({ selection }: { selection: ConnectionBoxSelection }): Promise<string> {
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
