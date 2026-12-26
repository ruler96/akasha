import { type ReadOnlyBrain } from './read-only-brain-port';

export type RehearsalFiles = {
  namesIn: ({ directory }: { directory: string }) => string[];
  textOf: ({ path }: { path: string }) => string;
  isDirectory: ({ path }: { path: string }) => boolean;
  makeTemporaryDirectory: ({ parent, prefix }: { parent: string | null; prefix: string }) => string;
  openReadOnlyBrain: ({ path }: { path: string }) => ReadOnlyBrain;
};
