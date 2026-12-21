import { describe, expect, it } from 'vitest';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { ARCHIVE_NOT_INDEXED_NOTE_PREFIX, ARCHIVE_PAGES_NOT_INDEXED_REASON, MediaMime, PDF_BATCH_PAGES } from './constants';
import { CommandOutcomeKind, type CommandOutcome, type CommandRunner } from './command-runner';
import { MediaTool } from './media-tool';
import { createMediaPreparation } from './media-preparer';
import { MediaToolFailedError } from './media-tool';
import { sipsImageConverter } from './image-converters';
import { zipOf, STORED } from './zip-fixture';

const CHAT = '01/12/2026, 10:00 - Maria: Oi\nisso é um teste\n01/12/2026, 10:01 - João: Certo\n';
const JPEG_BYTES = Buffer.from('ffd8ffe0', 'hex');
const ZIP_NAME = 'whatsapp.zip';
const OGG_HEADER = Buffer.from('OggS');
const PDF_HEADER = Buffer.from('%PDF-1.4\n');
const SPEECH_CHUNK_FILE = 'speech-000.mp3';
const FAILED_STATUS = 1;

async function zipInputOf({ bytes }: { bytes: Buffer }) {
  const directory = await mkdtemp(join(tmpdir(), 'zip-preparation-'));
  const inputPath = join(directory, ZIP_NAME);
  await writeFile(inputPath, bytes);
  return { inputPath, mime: MediaMime.Zip, size: bytes.length, label: 'media-whatsapp', extractText: false, fromPage: 1, directory };
}

type Invocation = { program: string; args: string[] };
type Answer = { status?: number; output?: string; files?: string[] };

function scriptedRunnerOf({
  invocations,
  answer,
}: {
  invocations: Invocation[];
  answer: (invocation: Invocation) => Answer;
}): CommandRunner {
  return async ({ program, args }): Promise<CommandOutcome> => {
    const invocation = { program, args };
    invocations.push(invocation);
    const { status = 0, output = '', files = [] } = answer(invocation);
    const target = args.at(-1);
    if (target !== undefined && isAbsolute(target)) {
      await Promise.all(files.map((name) => writeFile(join(dirname(target), name), name)));
    }
    return { kind: CommandOutcomeKind.Completed, status, output, errorOutput: '' };
  };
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
          { name: 'notes.xyz', data: Buffer.from('unknown') },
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
    expect(note).toBe(`${ARCHIVE_NOT_INDEXED_NOTE_PREFIX} ../escape.txt (unsafe_path); link.txt (symlink); notes.xyz (unsupported_type)`);
  });

  it('reads a voice note of the export through the audio path, so its speech chunks become renditions', async () => {
    const input = await zipInputOf({
      bytes: zipOf({ entries: [{ name: 'PTT-0001.opus', data: Buffer.concat([OGG_HEADER, Buffer.from('voice')]) }] }),
    });
    const invocations: Invocation[] = [];
    const preparation = createMediaPreparation({
      run: scriptedRunnerOf({
        invocations,
        answer: ({ program }) => (program === MediaTool.Ffmpeg ? { files: [SPEECH_CHUNK_FILE] } : { output: 'Stream #0:0: Audio: opus' }),
      }),
      imageConverter: sipsImageConverter({ run: unusedRunner }),
    });
    const { renditions } = await preparation(input);
    expect(invocations.map(({ program }) => program)).toContain(MediaTool.Ffmpeg);
    expect(renditions.map(({ mime }) => mime)).toEqual([MediaMime.Mp3]);
  });

  it('names the entry that could not be read and keeps the other entries', async () => {
    const input = await zipInputOf({
      bytes: zipOf({
        entries: [
          { name: 'broken.pdf', data: Buffer.concat([PDF_HEADER, Buffer.from('truncated')]) },
          { name: 'conversa.txt', data: Buffer.from(CHAT) },
        ],
      }),
    });
    const preparation = createMediaPreparation({
      run: scriptedRunnerOf({ invocations: [], answer: ({ program }) => (program === MediaTool.Pdfinfo ? { status: FAILED_STATUS } : {}) }),
      imageConverter: sipsImageConverter({ run: unusedRunner }),
    });
    const { renditions, note } = await preparation(input);
    expect(renditions.map(({ mime }) => mime)).toEqual([MediaMime.Text]);
    expect(note).toBe(`${ARCHIVE_NOT_INDEXED_NOTE_PREFIX} broken.pdf (${MediaTool.Pdfinfo})`);
  });

  it('renders the first batch of a scanned PDF inside the zip, and names the pages it did not render', async () => {
    const input = await zipInputOf({
      bytes: zipOf({ entries: [{ name: 'extrato-longo.pdf', data: Buffer.concat([PDF_HEADER, Buffer.from('scan')]) }] }),
    });
    const renderedPages = Array.from({ length: PDF_BATCH_PAGES }, (_, index) => `page-${index + 1}.png`);
    const preparation = createMediaPreparation({
      run: scriptedRunnerOf({
        invocations: [],
        answer: ({ program }) => {
          if (program === MediaTool.Pdfinfo) return { output: `Pages: ${PDF_BATCH_PAGES + 1}\n` };
          if (program === MediaTool.Pdftoppm) return { files: renderedPages };
          return {};
        },
      }),
      imageConverter: sipsImageConverter({ run: unusedRunner }),
    });
    const { renditions, note } = await preparation(input);
    expect(renditions.filter(({ mime }) => mime === MediaMime.Png)).toHaveLength(PDF_BATCH_PAGES);
    expect(note).toBe(
      `${ARCHIVE_NOT_INDEXED_NOTE_PREFIX} extrato-longo.pdf (${ARCHIVE_PAGES_NOT_INDEXED_REASON} ${PDF_BATCH_PAGES + 1}-${PDF_BATCH_PAGES + 1})`,
    );
  });

  it('fails a zip that is not an archive, naming the reason', async () => {
    const input = await zipInputOf({ bytes: Buffer.from('PK\u0003\u0004 damaged') });
    const preparation = createMediaPreparation({ run: unusedRunner, imageConverter: sipsImageConverter({ run: unusedRunner }) });
    await expect(preparation(input)).rejects.toThrow(MediaToolFailedError);
  });
});
