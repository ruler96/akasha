import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MediaTool } from './media-tool-names';
import { renditionPlanner } from './rendition-planner';

const {
  audioProbeOf,
  gifFramesOf,
  keyframeAtOf,
  keyframeNameOf,
  pdfInfoOf,
  pdfPagesOf,
  pdfTextOf,
  scannedPageOf,
  speechChunksOf,
  videoProbeOf,
} = renditionPlanner;

const INPUT_PATH = '/work/input.bin';
const DIRECTORY = '/work/out';

describe('rendition planner', () => {
  it('probes audio and video streams with ffprobe on the input', () => {
    expect(audioProbeOf({ inputPath: INPUT_PATH })).toMatchObject({ tool: MediaTool.Ffprobe });
    expect(audioProbeOf({ inputPath: INPUT_PATH }).args).toContain('a');
    expect(videoProbeOf({ inputPath: INPUT_PATH }).args.at(-1)).toBe(INPUT_PATH);
  });

  it('cuts speech into numbered mp3 chunks inside the directory', () => {
    const command = speechChunksOf({ inputPath: INPUT_PATH, directory: DIRECTORY });
    expect(command.tool).toBe(MediaTool.Ffmpeg);
    expect(command.args).toContain(INPUT_PATH);
    expect(command.args.at(-1)?.startsWith(DIRECTORY)).toBe(true);
  });

  it('names keyframes from one and takes one at the given second', () => {
    expect(keyframeNameOf({ index: 0 })).toMatch(/-001\.jpg$/);
    const command = keyframeAtOf({ inputPath: INPUT_PATH, directory: DIRECTORY, seconds: 12, name: 'frame.jpg' });
    expect(command.args).toContain('12');
    expect(command.args.at(-1)).toBe(join(DIRECTORY, 'frame.jpg'));
  });

  it('selects exactly the wanted gif frames', () => {
    const command = gifFramesOf({ inputPath: INPUT_PATH, directory: DIRECTORY, indices: [0, 4] });
    expect(command.args.some((argument) => argument.startsWith('select=eq(n\\,0)+eq(n\\,4),'))).toBe(true);
  });

  it('asks pdfinfo for the page count and pdftoppm for the batch range', () => {
    expect(pdfInfoOf({ inputPath: INPUT_PATH })).toEqual({ tool: MediaTool.Pdfinfo, args: [INPUT_PATH] });
    const pages = pdfPagesOf({ inputPath: INPUT_PATH, directory: DIRECTORY, firstPage: 3, lastPage: 7 });
    expect(pages.tool).toBe(MediaTool.Pdftoppm);
    expect(pages.args.slice(pages.args.indexOf('-f'), pages.args.indexOf('-f') + 4)).toEqual(['-f', '3', '-l', '7']);
  });

  it('extracts the pdf text to the given file and renders one scanned page', () => {
    expect(pdfTextOf({ inputPath: INPUT_PATH, textPath: '/work/out/text.txt' }).args.slice(-2)).toEqual([INPUT_PATH, '/work/out/text.txt']);
    const scanned = scannedPageOf({ inputPath: INPUT_PATH, outputBase: '/work/out/scan-5', pageNumber: 5 });
    expect(scanned.args).toContain('-f');
    expect(scanned.args.at(-1)).toBe('/work/out/scan-5');
  });
});
