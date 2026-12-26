import { type ConnectionBoxSelection } from '@akasha/core';

export type ConnectionCapabilityPort = {
  selection: () => Promise<ConnectionBoxSelection | null>;
  save: ({ selection, at }: { selection: ConnectionBoxSelection; at: string }) => Promise<void>;
  requestApproval: ({
    id,
    selection,
    at,
    expiresAt,
  }: {
    id: string;
    selection: ConnectionBoxSelection;
    at: string;
    expiresAt: string;
  }) => Promise<string>;
};
