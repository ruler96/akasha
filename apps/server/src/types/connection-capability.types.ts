import { type Clock } from '@akasha/core';
import { type ConnectionSelectionStore } from './connection-selection.types';

export type ConnectionContext = {
  ownerId: string;
  grantId: string;
  connectionSelections: ConnectionSelectionStore;
  origin: string;
  clock: Clock;
};
