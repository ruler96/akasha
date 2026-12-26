import { type ConnectionBoxSelection } from '@akasha/core';
import { RpcTarget } from 'cloudflare:workers';
import { APPROVAL_ROUTE_PREFIX } from '../constants';
import { type ConnectionCapabilityPort } from '../types/capabilities.types';
import { type ConnectionSelectionStore } from '../types/connection-selection.types';

type ConnectionContext = {
  ownerId: string;
  grantId: string;
  connectionSelections: ConnectionSelectionStore;
  origin: string;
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

  async save({ selection, at }: { selection: ConnectionBoxSelection; at: string }): Promise<void> {
    const { connectionSelections, grantId, ownerId } = this.#context;
    await connectionSelections.saveSelection({ grantId, ownerId, selection, at });
  }

  async requestApproval({
    id,
    selection,
    at,
    expiresAt,
  }: {
    id: string;
    selection: ConnectionBoxSelection;
    at: string;
    expiresAt: string;
  }): Promise<string> {
    const { connectionSelections, grantId, ownerId, origin } = this.#context;
    await connectionSelections.createApproval({ id, grantId, ownerId, selection, at, expiresAt });
    return `${origin}${APPROVAL_ROUTE_PREFIX}${id}`;
  }
}
