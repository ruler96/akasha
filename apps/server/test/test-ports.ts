import { testEnvironment } from './adapters/test-worker';
import { directoryTestOf } from './adapters/directory-test';
import { directoryInspectionOf } from './adapters/directory-inspection';
import { directoryRecoveryOf } from './adapters/directory-recovery';
import { testExtractionOf } from './adapters/extraction';
import { testDirectoryStoreOf } from './adapters/directory-store';
import { directoryOwnerRowsOf } from './adapters/directory-owner-rows';
import { ownerDeletionBindingsOf } from './adapters/owner-deletion-bindings';
import { serverCompositionOf } from './adapters/server-composition';
import { testUnavailablePreparationOf } from './adapters/unavailable-preparation';
import { workerFetcherOf } from './adapters/worker-fetcher';
import { oauthClientTestOf } from './adapters/oauth-client-test';
import type { DirectoryInspectionPort } from './directory-inspection-port';
import type { DirectoryOwnerRowsPort } from './directory-owner-rows-port';
import type { OwnerDeletionBindingsPort } from './owner-deletion-bindings-port';
import type { DirectoryRecoveryPort } from './directory-recovery-port';
import type { DirectoryTestPort } from './directory-test-port';
import type { ExtractionTestPort } from './extraction-port';
import type { ServerComposition } from './server-composition-port';
import type { DirectoryStore } from '../src/types/directory.types';
import type { MediaPreparationPort } from '../src/media-preparation-port';
import type { Fetcher, OAuthClientPort } from '@akasha/core';

export function testPortsOf(): {
  directory: DirectoryTestPort;
  directoryInspection: DirectoryInspectionPort;
  recovery: DirectoryRecoveryPort;
  directoryStore: DirectoryStore;
  unavailablePreparation: MediaPreparationPort;
  extraction: ExtractionTestPort;
  ownerRows: DirectoryOwnerRowsPort;
  ownerDeletionBindings: OwnerDeletionBindingsPort;
  workerFetcher: Fetcher;
  oauthClient: OAuthClientPort;
  server: ServerComposition;
} {
  return {
    directory: directoryTestOf({ database: testEnvironment.DIRECTORY }),
    directoryInspection: directoryInspectionOf({ database: testEnvironment.DIRECTORY }),
    recovery: directoryRecoveryOf({ database: testEnvironment.DIRECTORY }),
    directoryStore: testDirectoryStoreOf({ database: testEnvironment.DIRECTORY }),
    unavailablePreparation: testUnavailablePreparationOf(),
    extraction: testExtractionOf(),
    ownerRows: directoryOwnerRowsOf({ database: testEnvironment.DIRECTORY }),
    ownerDeletionBindings: ownerDeletionBindingsOf(),
    workerFetcher: workerFetcherOf(),
    oauthClient: oauthClientTestOf(),
    server: serverCompositionOf(),
  };
}
