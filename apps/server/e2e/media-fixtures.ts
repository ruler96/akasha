import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { DIRECTORY_MODE, FILE_MODE, SymlinkPolicy, WriteDisposition } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import type { ManifestEntry } from './types/media-fixtures.types';

const WORK_DIRECTORY_PREFIX = 'media-fixtures-';
const MANIFEST_FILE_NAME = 'manifest.json';
const SPEECH_VOICE = 'Luciana';
const SPEECH_FILE_FORMAT = 'WAVE';
const SPEECH_DATA_FORMAT = 'LEI16@16000';
const FONT_PATH = '/System/Library/Fonts/Supplemental/Arial.ttf';
const VIDEO_SPEECH_FILE = 'video-speech.mp4';
const VIDEO_SPEECH_TEXT = 'Esta é uma gravação de teste. A pessoa confirma o extrato do cartão e o pagamento da conta de luz.';
const VIDEO_SIZE = '640x360';
const VIDEO_RATE = 10;
const SCREEN_SILENT_FILE = 'screen-silent.mp4';
const SCREEN_SILENT_SECONDS = 8;
const SCANNED_FILE = 'scanned.pdf';
const SCANNED_PAGE_COUNT = 8;
const SCANNED_PAGE_SIZE = '1240x1754';
const SCANNED_PAGE_BACKGROUND = '#f4f1e8';
const SCANNED_PAGE_POINT_SIZE = 40;
const PHOTO_FILE = 'photo.heic';
const PHOTO_SIZE = '1200x900';
const NOISE_FILE = 'noise-25mb.png';
const NOISE_SIZE = '2900x2900';
const AUDIO_FILE = 'audio-40min.wav';
const AUDIO_PARAGRAPH = 'A reunião começou com a leitura da pauta. Cada pessoa apresentou o seu tema e respondeu às perguntas do grupo. ';
const AUDIO_PARAGRAPH_REPETITIONS = 316;

const fileSystem = nodeFileSystemOf();

enum FixtureMime {
  Mp4 = 'video/mp4',
  Png = 'image/png',
  Pdf = 'application/pdf',
  Heic = 'image/heic',
  Wav = 'audio/wav',
}

function run({ program, args, cwd }: { program: string; args: string[]; cwd: string }): void {
  execFileSync(program, args, { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
}

function durationSecondsOf({ path }: { path: string }): number {
  const text = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path], {
    encoding: 'utf8',
  });
  return Number(text.trim());
}

async function entryOf({
  directory,
  file,
  mime,
  durationSeconds,
}: {
  directory: string;
  file: string;
  mime: FixtureMime;
  durationSeconds: number | null;
}): Promise<ManifestEntry> {
  const { size } = await fileSystem.statOf({ path: join(directory, file) });
  return { file, mime, size, durationSeconds };
}

async function speechWavOf({ workDirectory, fileName, text }: { workDirectory: string; fileName: string; text: string }): Promise<string> {
  const textPath = join(workDirectory, `${fileName}.txt`);
  const wavPath = join(workDirectory, `${fileName}.wav`);
  await fileSystem.writeText({
    path: textPath,
    text,
    mode: FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
  run({
    program: 'say',
    args: ['-v', SPEECH_VOICE, '-f', textPath, '-o', wavPath, `--file-format=${SPEECH_FILE_FORMAT}`, `--data-format=${SPEECH_DATA_FORMAT}`],
    cwd: workDirectory,
  });
  return wavPath;
}

async function videoSpeech({ directory, workDirectory }: { directory: string; workDirectory: string }): Promise<ManifestEntry> {
  const speech = await speechWavOf({ workDirectory, fileName: 'video-speech', text: VIDEO_SPEECH_TEXT });
  run({
    program: 'ffmpeg',
    args: [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      `testsrc=size=${VIDEO_SIZE}:rate=${VIDEO_RATE}`,
      '-i',
      speech,
      '-shortest',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      VIDEO_SPEECH_FILE,
    ],
    cwd: directory,
  });
  return entryOf({
    directory,
    file: VIDEO_SPEECH_FILE,
    mime: FixtureMime.Mp4,
    durationSeconds: durationSecondsOf({ path: join(directory, VIDEO_SPEECH_FILE) }),
  });
}

async function screenSilent({ directory }: { directory: string }): Promise<ManifestEntry> {
  run({
    program: 'ffmpeg',
    args: [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      `testsrc=size=${VIDEO_SIZE}:rate=${VIDEO_RATE}:duration=${SCREEN_SILENT_SECONDS}`,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-an',
      SCREEN_SILENT_FILE,
    ],
    cwd: directory,
  });
  return entryOf({
    directory,
    file: SCREEN_SILENT_FILE,
    mime: FixtureMime.Mp4,
    durationSeconds: durationSecondsOf({ path: join(directory, SCREEN_SILENT_FILE) }),
  });
}

async function scannedPdf({ directory, workDirectory }: { directory: string; workDirectory: string }): Promise<ManifestEntry> {
  const pageNumbers = Array.from({ length: SCANNED_PAGE_COUNT }, (_, index) => index + 1);
  const pagePaths = pageNumbers.map((pageNumber) => {
    const pagePath = join(workDirectory, `page-${pageNumber}.png`);
    run({
      program: 'magick',
      args: [
        '-size',
        SCANNED_PAGE_SIZE,
        `xc:${SCANNED_PAGE_BACKGROUND}`,
        '-font',
        FONT_PATH,
        '-pointsize',
        String(SCANNED_PAGE_POINT_SIZE),
        '-fill',
        'black',
        '-annotate',
        '+120+200',
        `Documento digitalizado, página ${pageNumber}`,
        pagePath,
      ],
      cwd: workDirectory,
    });
    return pagePath;
  });
  run({ program: 'magick', args: [...pagePaths, join(directory, SCANNED_FILE)], cwd: directory });
  return entryOf({ directory, file: SCANNED_FILE, mime: FixtureMime.Pdf, durationSeconds: null });
}

async function photo({ directory, workDirectory }: { directory: string; workDirectory: string }): Promise<ManifestEntry> {
  const sourcePath = join(workDirectory, 'photo-source.png');
  run({ program: 'magick', args: ['-size', PHOTO_SIZE, 'plasma:blue-red', sourcePath], cwd: workDirectory });
  run({ program: 'sips', args: ['-s', 'format', 'heic', sourcePath, '--out', join(directory, PHOTO_FILE)], cwd: workDirectory });
  return entryOf({ directory, file: PHOTO_FILE, mime: FixtureMime.Heic, durationSeconds: null });
}

async function noise({ directory }: { directory: string }): Promise<ManifestEntry> {
  run({
    program: 'magick',
    args: ['-size', NOISE_SIZE, 'xc:', '+noise', 'Random', '-depth', '8', '-define', 'png:color-type=2', NOISE_FILE],
    cwd: directory,
  });
  return entryOf({ directory, file: NOISE_FILE, mime: FixtureMime.Png, durationSeconds: null });
}

async function longSpeech({ directory, workDirectory }: { directory: string; workDirectory: string }): Promise<ManifestEntry> {
  const text = Array.from({ length: AUDIO_PARAGRAPH_REPETITIONS }, () => AUDIO_PARAGRAPH).join('');
  const speech = await speechWavOf({ workDirectory, fileName: 'audio-40min', text });
  await fileSystem.writeBytes({
    path: join(directory, AUDIO_FILE),
    bytes: await fileSystem.readBytes({ path: speech, symlinkPolicy: SymlinkPolicy.Follow }),
    mode: FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
  return entryOf({
    directory,
    file: AUDIO_FILE,
    mime: FixtureMime.Wav,
    durationSeconds: durationSecondsOf({ path: join(directory, AUDIO_FILE) }),
  });
}

async function mergedManifest({ directory, generated }: { directory: string; generated: ManifestEntry[] }): Promise<ManifestEntry[]> {
  const manifestPath = join(directory, MANIFEST_FILE_NAME);
  const manifestExists = await fileSystem.existsOf({ path: manifestPath });
  const existing: ManifestEntry[] = manifestExists
    ? JSON.parse(await fileSystem.readText({ path: manifestPath, symlinkPolicy: SymlinkPolicy.Follow }))
    : [];
  const generatedNames = generated.map(({ file }) => file);
  return [...existing.filter(({ file }) => !generatedNames.includes(file)), ...generated];
}

async function main(): Promise<void> {
  const [directoryArgument] = process.argv.slice(2);
  if (directoryArgument === undefined) throw new Error('usage: media-fixtures.ts <fixture directory>');
  const directory = resolve(directoryArgument);
  await fileSystem.makeDirectory({ path: directory, mode: DIRECTORY_MODE });
  const workDirectory = await fileSystem.makeTemporaryDirectory({
    parent: fileSystem.temporaryParent(),
    prefix: WORK_DIRECTORY_PREFIX,
  });
  const generated = [
    await videoSpeech({ directory, workDirectory }),
    await screenSilent({ directory }),
    await scannedPdf({ directory, workDirectory }),
    await photo({ directory, workDirectory }),
    await noise({ directory }),
    await longSpeech({ directory, workDirectory }),
  ];
  await fileSystem.writeText({
    path: join(directory, MANIFEST_FILE_NAME),
    text: JSON.stringify(await mergedManifest({ directory, generated }), null, 2),
    mode: FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
  await fileSystem.removeTree({ path: workDirectory });
  console.log(JSON.stringify(generated.map(({ file, size, durationSeconds }) => ({ file, size, durationSeconds }))));
}

await main();
