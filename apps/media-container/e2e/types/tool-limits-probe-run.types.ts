import type { Clock } from '@akasha/core';
import type { FixtureName } from '../tool-limits-constants';
type ProbeOutcome = { kind: string };

type ProbeRunner = (input: { program: string; args: string[]; input: null }) => Promise<ProbeOutcome>;

type PreparationInput = {
  inputPath: string;
  mime: string;
  size: number;
  label: string;
  directory: string;
  extractText: boolean;
  fromPage: number;
};

type Rendition = { mime: string };

export type ToolLimitsProbePorts = {
  clock: Clock;
  probeRunner: ProbeRunner;
  prepare: (input: PreparationInput) => Promise<Rendition[]>;
  invokeSyntheticFfmpeg: () => Promise<unknown>;
  createDirectory: () => Promise<string>;
  fileSizeOf: (path: string) => Promise<number>;
  fixturePathOf: (name: FixtureName) => string;
  firstPage: number;
};
