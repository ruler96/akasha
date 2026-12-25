import { MEDIA_PDF_TEXT_CEILING_BYTES, systemClock } from '@akasha/core';
import { mkdtemp, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type CommandRunner } from '@akasha/core';
import { commandRunnerOf, zipArchiveReaderOf } from '@akasha/media-preparer/adapters';
import {
  createMediaPreparer,
  invoke,
  magickImageConverter,
  MediaTool,
  PDF_FIRST_PAGE,
} from '@akasha/media-preparer';
import {
  FIXTURE_DIRECTORY_IN_CONTAINER,
  FixtureName,
  HOLDS_OUTPUT_AFTER_PARENT_STOPS,
  IGNORES_TERMINATION_SCRIPT,
  PREPARATION_TIMEOUT_MILLISECONDS,
  PROBE_TIMEOUT_MILLISECONDS,
  ProbeScenario,
  RAW_VIDEO_ARGS,
} from './tool-limits-constants';

const probeRunner: CommandRunner = commandRunnerOf({ timeoutMilliseconds: PROBE_TIMEOUT_MILLISECONDS });
const preparationRunner: CommandRunner = commandRunnerOf({ timeoutMilliseconds: PREPARATION_TIMEOUT_MILLISECONDS });

async function stoppedOutcomeOf({
  program,
  args,
}: {
  program: string;
  args: string[];
}): Promise<{ kind: string; elapsedMilliseconds: number }> {
  const startedAt = systemClock.now();
  const outcome = await probeRunner({ program, args, input: null });
  return { kind: outcome.kind, elapsedMilliseconds: systemClock.now() - startedAt };
}

async function oversizedFailureOf(): Promise<string> {
  const attempt = invoke({ run: preparationRunner, tool: MediaTool.Ffmpeg, label: 'synthetic', args: RAW_VIDEO_ARGS });
  return attempt.then(
    () => 'no failure',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );
}

async function renditionMimesOf({ name, mime, extractText }: { name: FixtureName; mime: string; extractText: boolean }): Promise<string[]> {
  const inputPath = join(FIXTURE_DIRECTORY_IN_CONTAINER, name);
  const directory = await mkdtemp(join(tmpdir(), 'probe-'));
  const preparer = createMediaPreparer({
    read: zipArchiveReaderOf(),
    run: preparationRunner,
    imageConverter: magickImageConverter({ run: preparationRunner }),
    textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
  });
  const size = (await stat(inputPath)).size;
  const renditions = await preparer({ inputPath, mime, size, label: name, directory, extractText, fromPage: PDF_FIRST_PAGE });
  return renditions.map((rendition) => rendition.mime);
}

async function main(): Promise<void> {
  const results = {
    [ProbeScenario.IgnoresTermination]: await stoppedOutcomeOf({ program: 'node', args: ['-e', IGNORES_TERMINATION_SCRIPT] }),
    [ProbeScenario.HoldsOutput]: await stoppedOutcomeOf({ program: 'sh', args: ['-c', HOLDS_OUTPUT_AFTER_PARENT_STOPS] }),
    [ProbeScenario.OversizedOutput]: await oversizedFailureOf(),
    [ProbeScenario.CorruptVideo]: await renditionMimesOf({ name: FixtureName.CorruptVideo, mime: 'video/mp4', extractText: false }),
    [ProbeScenario.CorruptPdf]: await renditionMimesOf({ name: FixtureName.CorruptPdf, mime: 'application/pdf', extractText: false }),
  };
  console.log(JSON.stringify(results));
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
