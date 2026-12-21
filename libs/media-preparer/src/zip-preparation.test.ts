import { describe, expect, it } from 'vitest';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MediaMime } from './constants';
import { createMediaPreparation } from './media-preparer';
import { MediaToolFailedError } from './media-tool';
import { sipsImageConverter } from './image-converters';
import { zipOf, STORED } from './zip-fixture';
import { ArchiveSkipReason } from './zip-archive';

const CHAT = '01/12/2026, 10:00 - Maria: Oi\nisso é um teste\n01/12/2026, 10:01 - João: Certo\n';
const JPEG_BYTES = Buffer.from('ffd8ffe0', 'hex');
const ZIP_NAME = 'whatsapp.zip';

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
  it('turns the chat into a searchable text rendition and each photo into its own rendition, and names what it did not index', async () => {
    const input = await zipInputOf({
      bytes: zipOf({
        entries: [
          { name: 'Conversa do WhatsApp.txt', data: Buffer.from(CHAT) },
          { name: 'IMG-0001.jpg', data: JPEG_BYTES, method: STORED },
          { name: 'PTT-0002.opus', data: Buffer.from('voice') },
          { name: '../escape.txt', data: Buffer.from('nope') },
          { name: 'link.txt', data: Buffer.from('/etc/passwd'), externalAttributes: 0o120777 * 2 ** 16 },
        ],
      }),
    });
    const preparation = createMediaPreparation({ run: unusedRunner, imageConverter: sipsImageConverter({ run: unusedRunner }) });
    const { renditions, note } = await preparation(input);
    const chat = renditions.find(({ mime }) => mime === MediaMime.Text);
    const photo = renditions.find(({ mime }) => mime === MediaMime.Jpeg);
    expect(chat === undefined ? null : await readFile(chat.path, 'utf8')).toBe(
      '[01/12/2026, 10:00] Maria: Oi isso é um teste\n[01/12/2026, 10:01] João: Certo',
    );
    expect(photo === undefined ? null : await readFile(photo.path)).toEqual(JPEG_BYTES);
    expect(renditions).toHaveLength(2);
    expect(note).toBe(
      `archive entries not indexed: 3 (${ArchiveSkipReason.UnsafePath}, ${ArchiveSkipReason.Symlink}, ${ArchiveSkipReason.UnsupportedType})`,
    );
  });

  it('fails a zip that is not an archive, naming the reason', async () => {
    const input = await zipInputOf({ bytes: Buffer.from('PK\u0003\u0004 damaged') });
    const preparation = createMediaPreparation({ run: unusedRunner, imageConverter: sipsImageConverter({ run: unusedRunner }) });
    await expect(preparation(input)).rejects.toThrow(MediaToolFailedError);
  });
});
