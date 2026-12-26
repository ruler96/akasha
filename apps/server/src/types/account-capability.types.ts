import { type Clock, type OAuthProviderPort } from '@akasha/core';
import { type ConnectionSelectionStore } from '../connection-selection-port';
import { type DirectoryStore } from '../directory-port';

export type AccountContext = {
  ownerId: string;
  directory: DirectoryStore;
  connectionSelections: ConnectionSelectionStore;
  oauth: OAuthProviderPort;
  clock: Clock;
};
