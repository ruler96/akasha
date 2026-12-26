import { type Clock, type OAuthProviderPort } from '@akasha/core';
import { type ConnectionSelectionStore } from './connection-selection.types';
import { type DirectoryStore } from './directory.types';

export type AccountContext = {
  ownerId: string;
  directory: DirectoryStore;
  connectionSelections: ConnectionSelectionStore;
  oauth: OAuthProviderPort;
  clock: Clock;
};
