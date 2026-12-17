import type { ConnectionBoxSelection } from '@akasha/core';
import { RpcTarget } from 'cloudflare:workers';
import { APPROVAL_ROUTE_PREFIX, APPROVAL_TTL_SECONDS, MILLISECONDS_PER_SECOND } from './constants';
import { createApproval, findSelection, saveSelection } from './connection-selection';
import { nowInstant } from './time';

export enum SelectionOutcome {
  Stored = 'stored',
  ApprovalRequired = 'approval_required',
}

export type SelectionResult =
  | { outcome: SelectionOutcome.Stored }
  | { outcome: SelectionOutcome.ApprovalRequired; approvalUrl: string; boxesNeedingApproval: string[] };

type ConnectionContext = { ownerId: string; grantId: string; directory: D1Database; origin: string };

function boxesOfSelection({ selection }: { selection: ConnectionBoxSelection | null }): string[] {
  if (selection === null) return [];
  return selection.boxes;
}

// NB ADR 0009: the only way a tool reads or writes the box selection of a connection; owner and grant are fixed at construction from the verified token, so a tool cannot name another connection.
export class ConnectionCapability extends RpcTarget {
  readonly #context: ConnectionContext;

  constructor(context: ConnectionContext) {
    super();
    this.#context = context;
  }

  selection(): Promise<ConnectionBoxSelection | null> {
    return findSelection({ directory: this.#context.directory, grantId: this.#context.grantId });
  }

  async select({ selection, restrictedBoxes }: { selection: ConnectionBoxSelection; restrictedBoxes: string[] }): Promise<SelectionResult> {
    const { directory, grantId, ownerId } = this.#context;
    const grantedBoxes = boxesOfSelection({ selection: await this.selection() });
    const boxesNeedingApproval = restrictedBoxes.filter((slug) => !grantedBoxes.includes(slug));
    if (boxesNeedingApproval.length === 0) {
      await saveSelection({ directory, grantId, ownerId, selection, at: nowInstant() });
      return { outcome: SelectionOutcome.Stored };
    }
    return { outcome: SelectionOutcome.ApprovalRequired, approvalUrl: await this.#requestApproval({ selection }), boxesNeedingApproval };
  }

  async #requestApproval({ selection }: { selection: ConnectionBoxSelection }): Promise<string> {
    const { directory, grantId, ownerId, origin } = this.#context;
    const id = await createApproval({
      directory,
      grantId,
      ownerId,
      selection,
      at: nowInstant(),
      expiresAt: new Date(Date.now() + APPROVAL_TTL_SECONDS * MILLISECONDS_PER_SECOND).toISOString(),
    });
    return `${origin}${APPROVAL_ROUTE_PREFIX}${id}`;
  }
}
