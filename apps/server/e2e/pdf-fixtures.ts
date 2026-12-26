import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { FILE_MODE, SymlinkPolicy, WriteDisposition } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import type { PdfManifestEntry, PageSpec } from './types/pdf-fixtures.types';

const fileSystem = nodeFileSystemOf();
const MEBIBYTE = 1024 * 1024;
const TEXT_LAYER_FILE = 'text-layer.pdf';
const MIXED_FILE = 'mixed.pdf';
const BATCHED_FILE = 'batched.pdf';
const SCANNED_LONG_FILE = 'scanned-long.pdf';
const SCANNED_IN_ZIP_FILE = 'scanned-in-zip.zip';
const ZIP_MIME = 'application/zip';
const MANIFEST_FILE_NAME = 'manifest.json';
const TARGET_BYTES = 21 * MEBIBYTE;
const SCANNED_LONG_TARGET_BYTES = 2 * MEBIBYTE;
const LINES_PER_PAGE = 60;
const TEXT_LAYER_LINE = 'Extrato sintetico do dia, lancamento numero';
const MIXED_LINE = 'Recibo sintetico digitalizado em parte, item numero';
const SCANNED_PAGE_COUNT = 4;
const BATCHED_SCANNED_PAGE_COUNT = 105;
const SCANNED_LONG_PAGE_COUNT = 105;
const SCANNED_IMAGE_WIDTH = 2000;
const PDF_MIME = 'application/pdf';
const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const FONT_OBJECT_NUMBER = 3;
const FIRST_PAGE_OBJECT_NUMBER = 4;
const OBJECTS_PER_PAGE = 2;
const TEXT_PAGE_COUNT = 2700;
const PHOTO_NOISE_STRIDE = 97;
const IMAGE_PLACEHOLDER = -1;

async function writeBytesOf({ path, bytes }: { path: string; bytes: Buffer }): Promise<void> {
  await fileSystem.writeBytes({
    path,
    bytes,
    mode: FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
}

function textContentOf({ pageNumber, lineText }: { pageNumber: number; lineText: string }): string {
  const lines = Array.from({ length: LINES_PER_PAGE }, (_, index) => {
    const number = (pageNumber - 1) * LINES_PER_PAGE + index + 1;
    return `(${lineText} ${number}, valor sintetico ${number * 7}) Tj T*`;
  });
  return `BT /F1 9 Tf 36 760 Td 11 TL\n${lines.join('\n')}\nET`;
}

function scannedContentOf({ shiftPoints }: { shiftPoints: number }): string {
  return `q ${PAGE_WIDTH} 0 0 ${PAGE_HEIGHT} ${shiftPoints} 0 cm /Im1 Do Q`;
}

function streamObjectOf({ dictionary, data }: { dictionary: string; data: Buffer }): Buffer {
  return Buffer.concat([
    Buffer.from(`<< ${dictionary} /Length ${data.length} >>\nstream\n`, 'latin1'),
    data,
    Buffer.from('\nendstream', 'latin1'),
  ]);
}

function assemble({ bodies }: { bodies: Buffer[] }): Buffer {
  const header = Buffer.from('%PDF-1.4\n', 'latin1');
  const offsets: number[] = [];
  const chunks: Buffer[] = [header];
  let position = header.length;
  bodies.forEach((body, index) => {
    offsets.push(position);
    const chunk = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`, 'latin1'), body, Buffer.from('\nendobj\n', 'latin1')]);
    chunks.push(chunk);
    position += chunk.length;
  });
  const entries = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  const xref = `xref\n0 ${bodies.length + 1}\n0000000000 65535 f \n${entries}trailer\n<< /Size ${bodies.length + 1} /Root 1 0 R >>\nstartxref\n${position}\n%%EOF\n`;
  chunks.push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(chunks);
}

function documentOf({ pages, image }: { pages: PageSpec[]; image: { data: Buffer; width: number; height: number } }): Buffer {
  const kids = pages.map((_, index) => `${FIRST_PAGE_OBJECT_NUMBER + index * OBJECTS_PER_PAGE} 0 R`).join(' ');
  const pageBodies = pages.flatMap((page, index) => {
    const contentObjectNumber = FIRST_PAGE_OBJECT_NUMBER + index * OBJECTS_PER_PAGE + 1;
    const xobjects = page.imageObjectNumber === null ? '' : ` /XObject << /Im1 ${page.imageObjectNumber} 0 R >>`;
    const pageDictionary = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${FONT_OBJECT_NUMBER} 0 R >>${xobjects} >> /Contents ${contentObjectNumber} 0 R >>`;
    return [Buffer.from(pageDictionary, 'latin1'), streamObjectOf({ dictionary: '', data: Buffer.from(page.content, 'latin1') })];
  });
  const imageBodies = [
    streamObjectOf({
      dictionary: `/Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceGray /BitsPerComponent 8`,
      data: image.data,
    }),
  ];
  return assemble({
    bodies: [
      Buffer.from('<< /Type /Catalog /Pages 2 0 R >>', 'latin1'),
      Buffer.from(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`, 'latin1'),
      Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', 'latin1'),
      ...pageBodies,
      ...imageBodies,
    ],
  });
}

function photoImageOf({ bytes }: { bytes: number }): { data: Buffer; width: number; height: number } {
  const height = Math.ceil(bytes / SCANNED_IMAGE_WIDTH);
  const data = Buffer.alloc(SCANNED_IMAGE_WIDTH * height);
  for (let index = 0; index < data.length; index += PHOTO_NOISE_STRIDE) data[index] = index % 256;
  return { data, width: SCANNED_IMAGE_WIDTH, height };
}

function textPagesOf({ lineText }: { lineText: string }): PageSpec[] {
  return Array.from({ length: TEXT_PAGE_COUNT }, (_, index) => ({
    content: textContentOf({ pageNumber: index + 1, lineText }),
    imageObjectNumber: null,
  }));
}

function sizedPdfOf({
  pages,
  imageNumberOf,
  makeImage,
  targetBytes,
}: {
  pages: PageSpec[];
  imageNumberOf: (pageCount: number) => number;
  makeImage: (bytes: number) => { data: Buffer; width: number; height: number };
  targetBytes: number;
}): Buffer {
  const baseline = documentOf({ pages: withImageNumber({ pages, imageNumberOf }), image: makeImage(0) });
  const image = makeImage(targetBytes - baseline.length);
  return documentOf({ pages: withImageNumber({ pages, imageNumberOf }), image });
}

function withImageNumber({ pages, imageNumberOf }: { pages: PageSpec[]; imageNumberOf: (pageCount: number) => number }): PageSpec[] {
  return pages.map((page) =>
    page.imageObjectNumber === IMAGE_PLACEHOLDER ? { ...page, imageObjectNumber: imageNumberOf(pages.length) } : page,
  );
}

function textLayerPdf(): Buffer {
  const pages = [
    ...textPagesOf({ lineText: TEXT_LAYER_LINE }),
    { content: scannedContentOf({ shiftPoints: 0 }), imageObjectNumber: IMAGE_PLACEHOLDER },
  ];
  return sizedPdfOf({
    pages,
    imageNumberOf: imageObjectNumberOf,
    makeImage: (bytes) => photoImageOf({ bytes }),
    targetBytes: TARGET_BYTES,
  });
}

function mixedPdf(): Buffer {
  const scanned = Array.from({ length: SCANNED_PAGE_COUNT }, (_, index) => ({
    content: scannedContentOf({ shiftPoints: index + 1 }),
    imageObjectNumber: IMAGE_PLACEHOLDER,
  }));
  return sizedPdfOf({
    pages: [...textPagesOf({ lineText: MIXED_LINE }), ...scanned],
    imageNumberOf: imageObjectNumberOf,
    makeImage: (bytes) => photoImageOf({ bytes }),
    targetBytes: TARGET_BYTES,
  });
}

function batchedPdf(): Buffer {
  const scanned = Array.from({ length: BATCHED_SCANNED_PAGE_COUNT }, (_, index) => ({
    content: scannedContentOf({ shiftPoints: index + 1 }),
    imageObjectNumber: IMAGE_PLACEHOLDER,
  }));
  return sizedPdfOf({
    pages: [...textPagesOf({ lineText: MIXED_LINE }).slice(0, 1), ...scanned],
    imageNumberOf: imageObjectNumberOf,
    makeImage: (bytes) => photoImageOf({ bytes }),
    targetBytes: TARGET_BYTES,
  });
}

function scannedLongPdf(): Buffer {
  const scanned = Array.from({ length: SCANNED_LONG_PAGE_COUNT }, (_, index) => ({
    content: scannedContentOf({ shiftPoints: index + 1 }),
    imageObjectNumber: IMAGE_PLACEHOLDER,
  }));
  return sizedPdfOf({
    pages: scanned,
    imageNumberOf: imageObjectNumberOf,
    makeImage: (bytes) => photoImageOf({ bytes }),
    targetBytes: SCANNED_LONG_TARGET_BYTES,
  });
}

function imageObjectNumberOf(pageCount: number): number {
  return FIRST_PAGE_OBJECT_NUMBER + pageCount * OBJECTS_PER_PAGE;
}

function entryOf({ file, bytes }: { file: string; bytes: Buffer }): PdfManifestEntry {
  return { file, mime: PDF_MIME, size: bytes.length, durationSeconds: null };
}

function sha256Of({ bytes }: { bytes: Buffer }): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function main(): Promise<void> {
  const [directoryArgument] = process.argv.slice(2);
  if (directoryArgument === undefined) throw new Error('usage: pdf-fixtures.ts <fixture directory>');
  const directory = resolve(directoryArgument);
  const textLayer = textLayerPdf();
  const mixed = mixedPdf();
  const batched = batchedPdf();
  const scannedLong = scannedLongPdf();
  await writeBytesOf({ path: join(directory, TEXT_LAYER_FILE), bytes: textLayer });
  await writeBytesOf({ path: join(directory, MIXED_FILE), bytes: mixed });
  await writeBytesOf({ path: join(directory, BATCHED_FILE), bytes: batched });
  await writeBytesOf({ path: join(directory, SCANNED_LONG_FILE), bytes: scannedLong });
  execFileSync('zip', ['-q', SCANNED_IN_ZIP_FILE, SCANNED_LONG_FILE], { cwd: directory });
  const { size: zipSize } = await fileSystem.statOf({ path: join(directory, SCANNED_IN_ZIP_FILE) });
  await fileSystem.writeText({
    path: join(directory, MANIFEST_FILE_NAME),
    text: JSON.stringify(
      [
        entryOf({ file: TEXT_LAYER_FILE, bytes: textLayer }),
        entryOf({ file: MIXED_FILE, bytes: mixed }),
        entryOf({ file: BATCHED_FILE, bytes: batched }),
        entryOf({ file: SCANNED_LONG_FILE, bytes: scannedLong }),
        { file: SCANNED_IN_ZIP_FILE, mime: ZIP_MIME, size: zipSize, durationSeconds: null },
      ],
      null,
      2,
    ),
    mode: FILE_MODE,
    disposition: WriteDisposition.Truncate,
    symlinkPolicy: SymlinkPolicy.Follow,
  });
  console.log(
    JSON.stringify({
      textLayer: { bytes: textLayer.length, sha256: sha256Of({ bytes: textLayer }) },
      mixed: { bytes: mixed.length, sha256: sha256Of({ bytes: mixed }) },
      batched: { bytes: batched.length, sha256: sha256Of({ bytes: batched }) },
      scannedLong: { bytes: scannedLong.length, sha256: sha256Of({ bytes: scannedLong }) },
    }),
  );
}

await main();
