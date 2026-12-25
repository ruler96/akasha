import { resolve, join } from 'node:path';
import { Tool, ImportOutcome, MEDIA_FONT_NO_TEXT_REASON, MEDIA_NO_READABLE_TEXT_REASON, MediaJobStatus, systemClock } from '@akasha/core';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import {
  ANIMATED_GIF_FIXTURE,
  ANIMATED_GIF_FRAME_COUNT,
  ANIMATED_GIF_TOTAL_FRAMES,
  BATCHED_FIXTURE,
  BATCHED_SCANNED_PAGE_COUNT,
  BOX,
  COLORS_GIF_FIXTURE,
  COLORS_GIF_FRAME_COUNT,
  E2E_DIRECTORY,
  FIXTURES_FLAG,
  type FileReport,
  INTAKE_BLANK_BYTES,
  INTAKE_BLANK_MIME,
  INTAKE_BLANK_REFERENCE,
  INTAKE_UNSUPPORTED_BYTES,
  INTAKE_UNSUPPORTED_MIME,
  INTAKE_UNSUPPORTED_REFERENCE,
  type IntakeContract,
  JPEG_MIME,
  KEEP_FLAG,
  MIXED_FIXTURE,
  MIXED_SCANNED_PAGE_COUNT,
  MPEG_AUDIO_MIME,
  NOT_IMPORTED_FILE_NAME,
  NOT_IMPORTED_MIME,
  NOT_IMPORTED_REASON,
  NOT_IMPORTED_SHA256,
  NOT_IMPORTED_SIZE,
  PNG_MIME,
  REPOSITORY_DIRECTORY,
  SCANNED_IN_ZIP_FIXTURE,
  SCANNED_LONG_FIXTURE,
  SCANNED_LONG_PAGE_COUNT,
  SCANNED_LONG_PDF_FILE,
  SERVER_DIRECTORY,
  SPEECH_AAC_FIXTURE,
  STATE_PREFIX,
  TEXT_LAYER_FIXTURE,
  TEXT_LAYER_MIN_PARTS,
  type Toolbox,
  VOICE_NOTE_FIXTURE,
  VOICE_NOTE_SPEECH_CHUNK_COUNT,
} from './run-constants';
import { issueToken, startServer, stopServer, waitForServer } from './run-environment';
import { flagValue, loadFixtures, sha256Of } from './run-fixtures';
import { execute, runningContainers, workerMebibytes } from './run-processes';
import {
  lastPageFoundOf,
  processFixture,
  processInlineFixture,
  renditionShasOf,
  sourceIdOf,
  sourceTextOf,
  waitUntilSettled,
} from './run-settle';
import { importOneItem, putBytes, queryRows, toolboxOf } from './run-toolbox';

async function intakeContractOf({ toolbox, accessToken }: { toolbox: Toolbox; accessToken: string }): Promise<IntakeContract> {
  const unsupportedSha = await putBytes({ bytes: INTAKE_UNSUPPORTED_BYTES, mime: INTAKE_UNSUPPORTED_MIME, accessToken });
  const refusal = await importOneItem({
    toolbox,
    externalReference: INTAKE_UNSUPPORTED_REFERENCE,
    text: 'Nota de teste intake com anexo',
    media: [unsupportedSha],
  });
  const blankSha = await putBytes({ bytes: INTAKE_BLANK_BYTES, mime: INTAKE_BLANK_MIME, accessToken });
  const blank = await importOneItem({
    toolbox,
    externalReference: INTAKE_BLANK_REFERENCE,
    text: 'Nota de teste intake vazio',
    media: [blankSha],
  });
  if (blank.sourceId === null) throw new Error(`Import of the blank text failed: ${blank.reason}`);
  await waitUntilSettled({ ownerId: toolbox.ownerId, sourceId: blank.sourceId, sha256: blankSha });
  const blankJobs = await queryRows({
    ownerId: toolbox.ownerId,
    sql: 'SELECT status, last_error AS reason FROM media_jobs WHERE source_id = ?',
    params: [blank.sourceId],
  });
  return {
    unsupportedSha256: unsupportedSha,
    outcome: refusal.outcome,
    sourceId: refusal.sourceId,
    refusedMedia: refusal.refusedMedia,
    blankJobs: blankJobs.map((job) => ({ status: String(job.status), reason: job.reason === null ? null : String(job.reason) })),
  };
}

async function main(): Promise<void> {
  const directory = resolve(flagValue({ flag: FIXTURES_FLAG }));
  const stateDirectory = await mkdtemp(join(tmpdir(), STATE_PREFIX));
  const fixtures = await loadFixtures({ directory });
  await execute('pnpm', ['--filter', '@akasha/media-container', 'build'], { cwd: REPOSITORY_DIRECTORY });
  await execute(
    'pnpm',
    [
      'exec',
      'wrangler',
      'd1',
      'migrations',
      'apply',
      'DIRECTORY',
      '--local',
      '--config',
      join(E2E_DIRECTORY, 'wrangler.toml'),
      '--persist-to',
      stateDirectory,
    ],
    { cwd: SERVER_DIRECTORY },
  );
  const baselineContainers = await runningContainers();
  const server = startServer({ stateDirectory });
  try {
    await waitForServer();
    const { accessToken, ownerId } = await issueToken({ stateDirectory });
    const toolbox = toolboxOf({ accessToken, ownerId });
    await toolbox.call({ name: Tool.CreateBox, args: BOX });
    const rootPid = server.pid;
    if (rootPid === undefined) throw new Error('wrangler dev has no pid');
    console.log(`idle worker ${(await workerMebibytes({ rootPid })).toFixed(0)} MiB`);
    const reports = await fixtures.reduce<Promise<FileReport[]>>(
      async (previous, fixture) => [
        ...(await previous),
        fixture.file === null || fixture.sha256 === null
          ? await processInlineFixture({ fixture, toolbox, clock: systemClock })
          : await processFixture({
              fixture: { ...fixture, file: fixture.file, sha256: fixture.sha256 },
              directory,
              accessToken,
              toolbox,
              rootPid,
              baselineContainers,
              clock: systemClock,
            }),
      ],
      Promise.resolve([]),
    );
    console.log(JSON.stringify(reports, null, 2));
    const unsearchableFiles = reports.filter((report) => !report.searchVerified).map((report) => report.file);
    if (unsearchableFiles.length > 0) throw new Error(`not found by search: ${unsearchableFiles.join(', ')}`);
    const intake = await intakeContractOf({ toolbox, accessToken });
    console.log(JSON.stringify(intake, null, 2));
    const expectedRefusal = [
      { sha256: intake.unsupportedSha256, reason: `not supported: ${INTAKE_UNSUPPORTED_MIME}, ${MEDIA_FONT_NO_TEXT_REASON}` },
    ];
    const isTextKeptWithRefusal =
      intake.outcome === ImportOutcome.CreatedWithExceptions &&
      intake.sourceId !== null &&
      JSON.stringify(intake.refusedMedia) === JSON.stringify(expectedRefusal);
    if (!isTextKeptWithRefusal) throw new Error('the text was not kept with its unsupported media reported');
    const [blankJob] = intake.blankJobs;
    const isBlankFailedVisibly =
      intake.blankJobs.length === 1 && blankJob?.status === MediaJobStatus.Failed && blankJob.reason === MEDIA_NO_READABLE_TEXT_REASON;
    if (!isBlankFailedVisibly) throw new Error('blank text was not failed with a visible reason');
    await toolbox.call({
      name: Tool.RecordNotImported,
      args: {
        items: [
          {
            box: BOX.slug,
            name: NOT_IMPORTED_FILE_NAME,
            mime: NOT_IMPORTED_MIME,
            size: NOT_IMPORTED_SIZE,
            sha256: NOT_IMPORTED_SHA256,
            reason: NOT_IMPORTED_REASON,
            detail: NOT_IMPORTED_MIME,
          },
        ],
      },
    });
    const brief = (await toolbox.call({ name: Tool.Brief, args: {} })) as { notImported: number; notImportedLine: string | null };
    const isNotImportedInBrief =
      brief.notImported >= 1 && brief.notImportedLine !== null && brief.notImportedLine.includes(`em ${BOX.slug}: ${NOT_IMPORTED_REASON}`);
    if (!isNotImportedInBrief) throw new Error('the file recorded as not imported did not show in the brief');
    const textLayer = reports.find((report) => report.file === TEXT_LAYER_FIXTURE);
    const isTextLayerSplit = textLayer !== undefined && textLayer.parts >= TEXT_LAYER_MIN_PARTS && textLayer.partSearchVerified;
    if (textLayer !== undefined && !isTextLayerSplit) throw new Error(`${TEXT_LAYER_FIXTURE} did not split into searchable parts`);
    const mixed = reports.find((report) => report.file === MIXED_FIXTURE);
    const isMixedScannedPagesKept =
      mixed !== undefined && mixed.renditionMimes[PNG_MIME] === MIXED_SCANNED_PAGE_COUNT && mixed.searchVerified;
    if (mixed !== undefined && !isMixedScannedPagesKept) throw new Error(`${MIXED_FIXTURE} lost its scanned pages from search`);
    const batched = reports.find((report) => report.file === BATCHED_FIXTURE);
    const isBatchedScannedPagesKept =
      batched !== undefined && batched.renditionMimes[PNG_MIME] === BATCHED_SCANNED_PAGE_COUNT && batched.searchVerified;
    if (batched !== undefined && !isBatchedScannedPagesKept) throw new Error(`${BATCHED_FIXTURE} lost its batched pages`);
    const scannedLong = reports.find((report) => report.file === SCANNED_LONG_FIXTURE);
    const isScannedLongKept =
      scannedLong !== undefined && scannedLong.renditionMimes[PNG_MIME] === SCANNED_LONG_PAGE_COUNT && scannedLong.searchVerified;
    if (scannedLong !== undefined && !isScannedLongKept) throw new Error(`${SCANNED_LONG_FIXTURE} lost its scanned pages`);
    const voiceNote = reports.find((report) => report.file === VOICE_NOTE_FIXTURE);
    const isVoiceNoteSpoken =
      voiceNote !== undefined && voiceNote.renditionMimes[MPEG_AUDIO_MIME] === VOICE_NOTE_SPEECH_CHUNK_COUNT && voiceNote.searchVerified;
    if (voiceNote !== undefined && !isVoiceNoteSpoken) throw new Error(`${VOICE_NOTE_FIXTURE} did not become searchable speech`);
    const speechAac = reports.find((report) => report.file === SPEECH_AAC_FIXTURE);
    const isSpeechAacSpoken =
      speechAac !== undefined && speechAac.renditionMimes[MPEG_AUDIO_MIME] === VOICE_NOTE_SPEECH_CHUNK_COUNT && speechAac.searchVerified;
    if (speechAac !== undefined && !isSpeechAacSpoken) throw new Error(`${SPEECH_AAC_FIXTURE} did not become searchable speech`);
    const zipped = reports.find((report) => report.file === SCANNED_IN_ZIP_FIXTURE);
    if (zipped !== undefined) {
      const zipSha = await sha256Of({ path: join(directory, SCANNED_IN_ZIP_FIXTURE) });
      const entrySha = await sha256Of({ path: join(directory, SCANNED_LONG_PDF_FILE) });
      const pageShas = await renditionShasOf({ ownerId: toolbox.ownerId, sha256: entrySha, mime: PNG_MIME });
      const zipSourceId = await sourceIdOf({ ownerId: toolbox.ownerId, sha256: zipSha });
      const zipText = await sourceTextOf({ toolbox, sourceId: zipSourceId, offset: 0 });
      const isEveryPageKept = pageShas.length === SCANNED_LONG_PAGE_COUNT && pageShas.every((sha256) => zipText.includes(sha256));
      if (!isEveryPageKept) throw new Error(`${SCANNED_IN_ZIP_FIXTURE} lost its scanned pages`);
      const lastPageSha = pageShas.reduce((last, sha256) => (zipText.lastIndexOf(sha256) > zipText.lastIndexOf(last) ? sha256 : last));
      if (!(await lastPageFoundOf({ toolbox, sourceId: zipSourceId, sha256: lastPageSha })))
        throw new Error(`${SCANNED_IN_ZIP_FIXTURE} last page is not found by search`);
    }
    const animatedGif = reports.find((report) => report.file === ANIMATED_GIF_FIXTURE);
    const isAnimatedGifFramed =
      animatedGif !== undefined && animatedGif.renditionMimes[JPEG_MIME] === ANIMATED_GIF_FRAME_COUNT && animatedGif.searchVerified;
    if (animatedGif !== undefined && !isAnimatedGifFramed) throw new Error(`${ANIMATED_GIF_FIXTURE} did not become searchable frames`);
    const isTruncationSaid = animatedGif?.jobReasons.rendered === `${ANIMATED_GIF_FRAME_COUNT} of ${ANIMATED_GIF_TOTAL_FRAMES} frames read`;
    if (animatedGif !== undefined && !isTruncationSaid) throw new Error(`${ANIMATED_GIF_FIXTURE} did not say how many frames it read`);
    const colorsGif = reports.find((report) => report.file === COLORS_GIF_FIXTURE);
    const isColorsGifFramed =
      colorsGif !== undefined && colorsGif.renditionMimes[JPEG_MIME] === COLORS_GIF_FRAME_COUNT && colorsGif.searchVerified;
    if (colorsGif !== undefined && !isColorsGifFramed) throw new Error(`${COLORS_GIF_FIXTURE} did not become searchable frames`);
  } finally {
    await stopServer({ server });
    if (!process.argv.includes(KEEP_FLAG)) await rm(stateDirectory, { recursive: true, force: true });
    console.log(`state ${stateDirectory}`);
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
