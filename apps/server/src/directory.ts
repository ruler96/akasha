import type { PasskeyTransport } from './passkey-port';
import type { ChunkKind, RelationshipReview, Sensitivity, UserLocale } from '@akasha/core';

export const DIRECTORY_UNAVAILABLE_MESSAGE = 'The directory cannot be read';

export class DirectoryUnavailableError extends Error {}
