import { type RecordDigestPort } from '@akasha/core';
import { type RoleContext } from './context.types';
import { type MediaPreparationPort } from '../media-preparation-port';

export type PreparationRepositories = Pick<
  RoleContext,
  'intakeRepository' | 'mediaJobRepository' | 'mediaPreparationRepository' | 'splitRepository' | 'unitOfWork'
>;

export type ReadMediaRange = ({
  sha256,
  offset,
  length,
}: {
  sha256: string;
  offset: number;
  length: number;
}) => Promise<ArrayBuffer | null>;

export type WriteMedia = ({ sha256, mime, bytes }: { sha256: string; mime: string; bytes: ArrayBuffer }) => Promise<void>;

export type PreparationEnvironment = {
  port: MediaPreparationPort;
  ownerId: string;
  readRange: ReadMediaRange;
  writeMedia: WriteMedia;
  digest: RecordDigestPort;
};
