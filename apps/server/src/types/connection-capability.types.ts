import { type ConnectionSelectionStore } from '../connection-selection-port';

export type ConnectionContext = {
  ownerId: string;
  grantId: string;
  connectionSelections: ConnectionSelectionStore;
  origin: string;
};
