import { spawnSync } from 'node:child_process';
import type { FixtureEncoder } from '../fixture-encoder-port';

const FFMPEG_PROGRAM = 'ffmpeg';
const FFMPEG_QUIET_ARGUMENTS = ['-hide_banner', '-loglevel', 'error', '-y'];

export function ffmpegFixtureEncoderOf(): FixtureEncoder {
  return {
    encode({ args }) {
      const result = spawnSync(FFMPEG_PROGRAM, [...FFMPEG_QUIET_ARGUMENTS, ...args], { encoding: 'utf8' });
      if (result.error !== undefined) throw result.error;
      if (result.status !== 0) throw new Error(result.stderr);
    },
  };
}
