import { MEDIA_TRANSFER_TIMEOUT } from '@akasha/client';
import { brainConnectionOf as connectionOf } from '@akasha/client/adapters';
import type { BrainConnector } from '@akasha/core';

export const brainConnectionOf: BrainConnector = ({ session, fetcher }) =>
  connectionOf({ session, fetcher, transferTimeout: MEDIA_TRANSFER_TIMEOUT });
