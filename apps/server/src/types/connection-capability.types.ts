import { type Clock, type Random } from '@akasha/core';
import { type ConnectionSelectionStore } from './connection-selection.types';

export type ConnectionContext = {
  ownerId: string;
  grantId: string;
  connectionSelections: ConnectionSelectionStore;
  origin: string;
  clock: Clock;
  random: Random;
};
