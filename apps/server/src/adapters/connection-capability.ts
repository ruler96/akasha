import type { AgentRole, BoxRecord, ConnectionBoxSelection, ConnectionSelecting, SelectionResult } from '@akasha/core';
import { RpcTarget } from 'cloudflare:workers';
import type { ConnectionCapabilityPort } from '../capabilities';
import type { ConnectionSelectionStore } from '../connection-selection';

type ConnectionContext = {
  ownerId: string;
  grantId: string;
  connectionSelections: ConnectionSelectionStore;
  selecting: ConnectionSelecting;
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

  select({
    selection,
    foundBoxes,
    role,
  }: {
    selection: ConnectionBoxSelection;
    foundBoxes: BoxRecord[];
    role: AgentRole;
  }): Promise<SelectionResult> {
    const { ownerId, grantId, selecting } = this.#context;
    return selecting.select({ ownerId, grantId, selection, foundBoxes, role });
  }
}
