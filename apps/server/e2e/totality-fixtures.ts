import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { FILE_MODE, MediaType, SymlinkPolicy, WriteDisposition } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import type { TotalityEntry } from './types/totality-fixtures.types';

const fileSystem = nodeFileSystemOf();
const MEBIBYTE = 1024 * 1024;
const MARKER = 'EXTRATO DE TESTE';
const MANIFEST_FILE_NAME = 'totality-manifest.json';
const LARGE_CSV_BYTES = 21 * MEBIBYTE;
const LARGE_TEXT_LINE_COUNT = 1_500_000;
const LARGE_TEXT_LAST_TERM = 'fimdotextogrande';
const LARGE_AUDIO_SECONDS = 14 * 60;
const LARGE_IMAGE_WIDTH_PIXELS = 3000;
const LARGE_IMAGE_HEIGHT_PIXELS = 2000;
const WHATSAPP_ZIP_FILE = 'whatsapp-grande.zip';
const WHATSAPP_TYPES_ZIP_FILE = 'whatsapp-tipos.zip';
const WHATSAPP_PHOTO_NAMES = ['IMG-0001.jpg', 'IMG-0002.jpg', 'IMG-0003.jpg'];
const WHATSAPP_PHOTO_SIZE = '3000x2000';
const LARGE_CSV_HEADER = 'data,descricao,valor';
const LARGE_CSV_MIN_ROW_BYTES = 40;
const ANIMATED_GIF_SECONDS = 45;
const ANIMATED_GIF_SIZE = '320x240';
const ANIMATED_GIF_RATE = 1;
const COLORS_GIF_SECONDS = 1;
const AAC_SECONDS = 20;

function run({ directory, program, args }: { directory: string; program: string; args: string[] }): void {
  execFileSync(program, args, { cwd: directory, stdio: 'ignore' });
}

async function writeTextOf({ path, text }: { path: string; text: string }): Promise<void> {
  await fileSystem.writeText({
    path,
    text,
    mode: FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
}

function textPdfOf({ line }: { line: string }): string {
  const stream = `BT /F1 18 Tf 40 760 Td (${line}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  const body = objects.map((object, index) => `${index + 1} 0 obj\n${object}\nendobj\n`).join('');
  return `%PDF-1.4\n${body}trailer\n<< /Root 1 0 R /Size ${objects.length + 1} >>\n%%EOF\n`;
}

async function writeTotalityFixtures({ directory }: { directory: string }): Promise<TotalityEntry[]> {
  await writeTextOf({ path: join(directory, 'pdf-text.pdf'), text: textPdfOf({ line: MARKER }) });
  await writeTextOf({ path: join(directory, 'pdf-octet.pdf'), text: textPdfOf({ line: MARKER }) });
  run({ directory, program: 'magick', args: ['-size', '800x600', 'xc:white', 'chat.png'] });
  run({ directory, program: 'magick', args: ['chat.png', 'pdf-scanned.pdf'] });
  run({
    directory,
    program: 'magick',
    args: ['-size', `${LARGE_IMAGE_WIDTH_PIXELS}x${LARGE_IMAGE_HEIGHT_PIXELS}`, 'xc:', '+noise', 'Random', 'large-image.png'],
  });
  run({
    directory,
    program: 'ffmpeg',
    args: ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-c:a', 'pcm_s16le', 'audio.wav'],
  });
  run({
    directory,
    program: 'ffmpeg',
    args: [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=duration=3:size=320x240:rate=5',
      '-f',
      'lavfi',
      '-i',
      'anullsrc',
      '-shortest',
      '-c:v',
      'libx264',
      '-c:a',
      'aac',
      'video.mp4',
    ],
  });
  await writeTextOf({ path: join(directory, 'meet.vtt'), text: `WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n${MARKER} meet\n` });
  await writeTextOf({
    path: join(directory, 'Conversa do WhatsApp com Maria.txt'),
    text: `01/12/2026, 10:00 - Maria: ${MARKER} whatsapp\n01/12/2026, 10:01 - Joao: Certo,\nvamos amanha\n`,
  });
  WHATSAPP_PHOTO_NAMES.forEach((name) =>
    run({ directory, program: 'magick', args: ['-size', WHATSAPP_PHOTO_SIZE, 'plasma:fractal', '-quality', '100', name] }),
  );
  run({
    directory,
    program: 'zip',
    args: ['-q', WHATSAPP_ZIP_FILE, 'Conversa do WhatsApp com Maria.txt', ...WHATSAPP_PHOTO_NAMES],
  });
  run({
    directory,
    program: 'ffmpeg',
    args: ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:a', 'libopus', 'PTT-0001.opus'],
  });
  run({
    directory,
    program: 'ffmpeg',
    args: [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=440:duration=${AAC_SECONDS}`,
      '-c:a',
      'aac',
      '-b:a',
      '64k',
      '-f',
      'adts',
      'voice-note.aac',
    ],
  });
  run({ directory, program: 'say', args: ['-v', 'Luciana', '-o', 'fala.aiff', `${MARKER} fala de teste`] });
  run({ directory, program: 'ffmpeg', args: ['-y', '-loglevel', 'error', '-i', 'fala.aiff', '-c:a', 'aac', '-f', 'adts', 'fala.aac'] });
  run({ directory, program: 'magick', args: ['-size', '200x200', 'xc:white', 'IMG-0004.png'] });
  run({ directory, program: 'sips', args: ['-s', 'format', 'heic', 'IMG-0004.png', '--out', 'IMG-0004.heic'] });
  run({ directory, program: 'zip', args: ['-q', WHATSAPP_TYPES_ZIP_FILE, 'PTT-0001.opus', 'IMG-0004.heic', 'pdf-text.pdf', 'video.mp4'] });
  await writeTextOf({
    path: join(directory, 'mensagem.eml'),
    text: `From: maria@example.com\nSubject: ${MARKER} email\nContent-Type: text/plain\n\nCorpo ${MARKER} email\n`,
  });
  await writeTextOf({ path: join(directory, 'pagina.html'), text: `<html><body><p>${MARKER} url</p></body></html>` });
  await writeTextOf({ path: join(directory, 'conta.csv'), text: `data,descricao,valor\n2026-12-01,${MARKER} csv,10.00\n` });
  await writeTextOf({
    path: join(directory, 'agenda.ics'),
    text: `BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:${MARKER} ics\nDTSTART:20261201T100000Z\nEND:VEVENT\nEND:VCALENDAR\n`,
  });
  const largeCsvRowCount = Math.ceil(LARGE_CSV_BYTES / LARGE_CSV_MIN_ROW_BYTES);
  const largeCsvRows = Array.from({ length: largeCsvRowCount }, (_, index) => `2026-12-01,${MARKER} grande ${index},10.00`);
  await writeTextOf({ path: join(directory, 'conta-grande.csv'), text: [LARGE_CSV_HEADER, ...largeCsvRows].join('\n') });
  await writeTextOf({
    path: join(directory, 'texto-grande.txt'),
    text: [
      ...Array.from(
        { length: LARGE_TEXT_LINE_COUNT - 1 },
        (_, index) => `${MARKER} linha ${index}, texto de teste para encher o arquivo\n`,
      ),
      `${MARKER} ${LARGE_TEXT_LAST_TERM}\n`,
    ].join(''),
  });
  run({
    directory,
    program: 'ffmpeg',
    args: [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=440:duration=${LARGE_AUDIO_SECONDS}`,
      '-ac',
      '1',
      '-ar',
      '16000',
      '-c:a',
      'pcm_s16le',
      'audio-grande.wav',
    ],
  });
  run({
    directory,
    program: 'ffmpeg',
    args: [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      `testsrc=duration=${ANIMATED_GIF_SECONDS}:size=${ANIMATED_GIF_SIZE}:rate=${ANIMATED_GIF_RATE}`,
      'animated.gif',
    ],
  });
  run({
    directory,
    program: 'ffmpeg',
    args: [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      `color=c=red:s=320x240:r=1:d=${COLORS_GIF_SECONDS}`,
      '-f',
      'lavfi',
      '-i',
      `color=c=lime:s=320x240:r=1:d=${COLORS_GIF_SECONDS}`,
      '-f',
      'lavfi',
      '-i',
      `color=c=blue:s=320x240:r=1:d=${COLORS_GIF_SECONDS}`,
      '-filter_complex',
      '[0:v][1:v][2:v]concat=n=3:v=1:a=0',
      '-r',
      '1',
      'colors.gif',
    ],
  });
  return [
    { sourceType: MediaType.Note, file: null, mime: 'text/plain' },
    { sourceType: MediaType.MeetTranscript, file: 'meet.vtt', mime: 'text/vtt' },
    { sourceType: MediaType.ChatScreenshot, file: 'chat.png', mime: 'image/png' },
    { sourceType: MediaType.PdfText, file: 'pdf-text.pdf', mime: 'application/pdf' },
    { sourceType: MediaType.PdfText, file: 'pdf-octet.pdf', mime: 'application/octet-stream' },
    { sourceType: MediaType.PdfScanned, file: 'pdf-scanned.pdf', mime: 'application/pdf' },
    { sourceType: MediaType.Audio, file: 'audio.wav', mime: 'audio/wav' },
    { sourceType: MediaType.Audio, file: 'audio-grande.wav', mime: 'audio/wav' },
    { sourceType: MediaType.Audio, file: 'voice-note.aac', mime: 'audio/aac' },
    { sourceType: MediaType.Audio, file: 'fala.aac', mime: 'audio/aac' },
    { sourceType: MediaType.Note, file: 'texto-grande.txt', mime: 'text/plain', lastPartTerm: LARGE_TEXT_LAST_TERM },
    { sourceType: MediaType.ZipWhatsapp, file: WHATSAPP_ZIP_FILE, mime: 'application/zip' },
    { sourceType: MediaType.ZipWhatsapp, file: WHATSAPP_TYPES_ZIP_FILE, mime: 'application/zip' },
    { sourceType: MediaType.Email, file: 'mensagem.eml', mime: 'message/rfc822' },
    { sourceType: MediaType.Url, file: 'pagina.html', mime: 'text/html' },
    { sourceType: MediaType.BankCsv, file: 'conta.csv', mime: 'text/csv' },
    { sourceType: MediaType.CalendarIcs, file: 'agenda.ics', mime: 'text/calendar' },
    { sourceType: MediaType.Audio, file: 'video.mp4', mime: 'video/mp4' },
    { sourceType: MediaType.BankCsv, file: 'conta-grande.csv', mime: 'text/csv' },
    { sourceType: MediaType.ChatScreenshot, file: 'large-image.png', mime: 'image/png' },
    { sourceType: MediaType.Note, file: 'animated.gif', mime: 'image/gif' },
    { sourceType: MediaType.Note, file: 'colors.gif', mime: 'image/gif' },
  ];
}

async function main(): Promise<void> {
  const [directoryArgument] = process.argv.slice(2);
  if (directoryArgument === undefined) throw new Error('usage: totality-fixtures.ts <fixture directory>');
  const directory = resolve(directoryArgument);
  const entries = await writeTotalityFixtures({ directory });
  await writeTextOf({ path: join(directory, MANIFEST_FILE_NAME), text: JSON.stringify(entries, null, 2) });
}

await main();
