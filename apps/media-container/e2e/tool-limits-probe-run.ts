import type { Clock } from '@akasha/core';
import { FixtureName, HOLDS_OUTPUT_AFTER_PARENT_STOPS, IGNORES_TERMINATION_SCRIPT, ProbeScenario } from './tool-limits-constants';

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

async function stoppedOutcomeOf({ ports, program, args }: { ports: ToolLimitsProbePorts; program: string; args: string[] }) {
  const startedAt = ports.clock.now();
  const outcome = await ports.probeRunner({ program, args, input: null });
  return { kind: outcome.kind, elapsedMilliseconds: ports.clock.now() - startedAt };
}

async function oversizedFailureOf({ ports }: { ports: ToolLimitsProbePorts }): Promise<string> {
  return ports.invokeSyntheticFfmpeg().then(
    () => 'no failure',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );
}

async function renditionMimesOf({
  ports,
  name,
  mime,
  extractText,
}: {
  ports: ToolLimitsProbePorts;
  name: FixtureName;
  mime: string;
  extractText: boolean;
}): Promise<string[]> {
  const inputPath = ports.fixturePathOf(name);
  const directory = await ports.createDirectory();
  const size = await ports.fileSizeOf(inputPath);
  const renditions = await ports.prepare({ inputPath, mime, size, label: name, directory, extractText, fromPage: ports.firstPage });
  return renditions.map((rendition) => rendition.mime);
}

export async function runToolLimitsProbe(ports: ToolLimitsProbePorts): Promise<void> {
  const results = {
    [ProbeScenario.IgnoresTermination]: await stoppedOutcomeOf({ ports, program: 'node', args: ['-e', IGNORES_TERMINATION_SCRIPT] }),
    [ProbeScenario.HoldsOutput]: await stoppedOutcomeOf({ ports, program: 'sh', args: ['-c', HOLDS_OUTPUT_AFTER_PARENT_STOPS] }),
    [ProbeScenario.OversizedOutput]: await oversizedFailureOf({ ports }),
    [ProbeScenario.CorruptVideo]: await renditionMimesOf({ ports, name: FixtureName.CorruptVideo, mime: 'video/mp4', extractText: false }),
    [ProbeScenario.CorruptPdf]: await renditionMimesOf({
      ports,
      name: FixtureName.CorruptPdf,
      mime: 'application/pdf',
      extractText: false,
    }),
  };
  console.log(JSON.stringify(results));
}
