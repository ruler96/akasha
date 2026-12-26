import { describe, expect, it } from 'vitest';
import { MEDIA_PDF_TEXT_CEILING_BYTES, MediaMime } from '@akasha/core';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ARCHIVE_NOT_INDEXED_NOTE_PREFIX } from '../constants';
import { mediaRenditionsOf } from '../rendition-plan';
import { createMediaPreparation } from './media-preparer';
import { sipsImageConverter } from './image-converters';
import { zipOf, STORED } from './zip-fixture';
import { ArchiveSkipReason } from './zip-archive';

const CHAT = '01/12/2026, 10:00 - Maria: Oi\nisso é um teste\n01/12/2026, 10:01 - João: Certo\n';
const JPEG_BYTES = Buffer.from('ffd8ffe0', 'hex');
const ZIP_NAME = 'whatsapp.zip';
const OGG_HEADER = Buffer.from('OggS');
const PDF_HEADER = Buffer.from('%PDF-1.4\n');
const ZIP_HEADER = Buffer.from('504b0304', 'hex');

async function zipInputOf({ bytes }: { bytes: Buffer }) {
  const directory = await mkdtemp(join(tmpdir(), 'zip-preparation-'));
  const inputPath = join(directory, ZIP_NAME);
  await writeFile(inputPath, bytes);
  return { inputPath, mime: MediaMime.Zip, size: bytes.length, label: 'media-whatsapp', extractText: false, fromPage: 1, directory };
}

const unusedRunner = async () => {
  throw new Error('the archive path runs no command');
};

describe('archive preparation', () => {
  it('hands each readable entry over as its own rendition with its type, and names the entries it did not read', async () => {
    const input = await zipInputOf({
      bytes: zipOf({
        entries: [
          { name: 'Conversa do WhatsApp.txt', data: Buffer.from(CHAT) },
          { name: 'IMG-0001.jpg', data: JPEG_BYTES, method: STORED },
          { name: 'notes.xyz', data: Buffer.from('unknown') },
          { name: '../escape.txt', data: Buffer.from('nope') },
        ],
      }),
    });
    const preparation = createMediaPreparation({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
      run: unusedRunner,
      imageConverter: sipsImageConverter({ run: unusedRunner }),
    });
    const { renditions, note } = await preparation(input);
    expect(renditions.map(({ mime }) => mime)).toEqual([MediaMime.Text, MediaMime.Jpeg]);
    const chat = renditions.find(({ mime }) => mime === MediaMime.Text);
    const photo = renditions.find(({ mime }) => mime === MediaMime.Jpeg);
    expect(chat === undefined ? null : await readFile(chat.path, 'utf8')).toBe(CHAT);
    expect(photo === undefined ? null : await readFile(photo.path)).toEqual(JPEG_BYTES);
    expect(note).toBe(
      `${ARCHIVE_NOT_INDEXED_NOTE_PREFIX} ../escape.txt (${ArchiveSkipReason.UnsafePath}); notes.xyz (${ArchiveSkipReason.UnsupportedType})`,
    );
  });

  it('hands a voice note and a PDF over as their own media, without running any tool on them', async () => {
    const input = await zipInputOf({
      bytes: zipOf({
        entries: [
          { name: 'PTT-0001.opus', data: Buffer.concat([OGG_HEADER, Buffer.from('voice')]) },
          { name: 'extrato.pdf', data: Buffer.concat([PDF_HEADER, Buffer.from('scan')]) },
        ],
      }),
    });
    const preparation = createMediaPreparation({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
      run: unusedRunner,
      imageConverter: sipsImageConverter({ run: unusedRunner }),
    });
    const { renditions, note } = await preparation(input);
    expect(renditions.map(({ mime }) => mime)).toEqual([MediaMime.Opus, MediaMime.Pdf]);
    expect(note).toBeNull();
  });

  it('fails a zip that is not an archive, naming the reason', async () => {
    const input = await zipInputOf({ bytes: Buffer.concat([ZIP_HEADER, Buffer.from('not a zip at all')]) });
    const preparation = createMediaPreparation({
      mediaRenditions: mediaRenditionsOf,
      textCeilingBytes: MEDIA_PDF_TEXT_CEILING_BYTES,
      run: unusedRunner,
      imageConverter: sipsImageConverter({ run: unusedRunner }),
    });
    await expect(preparation(input)).rejects.toThrow('the archive was rejected');
  });
});
