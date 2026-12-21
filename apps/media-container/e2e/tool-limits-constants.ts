export const IMAGE_TAG = 'akasha-media-container:tool-limits';
export const UPLOAD_CONTAINER_NAME = 'akasha-tool-limits-upload';
export const UPLOAD_HOST_PORT = 18181;
export const CONTAINER_PORT = 8080;
export const STATUS_POLL_MILLISECONDS = 500;
export const STATUS_POLL_ATTEMPTS = 120;
export const UPLOAD_MIME = 'video/mp4';
export const STOPPED_FIRST_PART_BYTES = 1024 * 1024;
export const STOPPED_PART_WRITE_BYTES = 1024;
export const STOPPED_RESUME_BYTES = 512;

export enum HttpStatus {
  Ok = 200,
  Accepted = 202,
}

export const LONG_AUDIO_SECONDS = 1200;
export const DELETE_AFTER_TOOL_STARTS_MILLISECONDS = 1000;
export const TOOL_EXIT_WAIT_ATTEMPTS = 20;
export const TOOL_PROCESS_NAME = 'ffmpeg';
export const AUDIO_WAV_MIME = 'audio/wav';
export const PROBE_BUNDLE_NAME = 'tool-limits-probe.mjs';
export const FIXTURE_DIRECTORY_IN_CONTAINER = '/fixtures';
export const PROBE_BUNDLE_PATH_IN_CONTAINER = '/app/probe.mjs';
export const PROBE_TIMEOUT_MILLISECONDS = 1_000;
export const PREPARATION_TIMEOUT_MILLISECONDS = 10 * 60 * 1000;
export const GRANDCHILD_LIFETIME_SECONDS = 30;
export const RUNS_UNTIL_KILLED_MILLISECONDS = 1_000;
export const IGNORES_TERMINATION = `process.on('SIGTERM', () => {}); setInterval(() => {}, ${RUNS_UNTIL_KILLED_MILLISECONDS})`;
export const HOLDS_OUTPUT_AFTER_PARENT_STOPS = `sleep ${GRANDCHILD_LIFETIME_SECONDS} & sleep ${GRANDCHILD_LIFETIME_SECONDS}`;
export const RAW_VIDEO_ARGS = [
  '-hide_banner',
  '-loglevel',
  'error',
  '-f',
  'lavfi',
  '-i',
  'testsrc=size=1920x1080:rate=30',
  '-t',
  '10',
  '-f',
  'rawvideo',
  '-pix_fmt',
  'rgb24',
  '-',
];
export const SIGKILL_BOUND_MILLISECONDS = 5_000;
export const OUTPUT_CAP_REASON = 'printed more than 16777216 bytes';
export const CORRUPT_VIDEO_TIMES_FRACTION = 0.4;
export const CORRUPT_VIDEO_BYTES = 64 * 1024;
export const CORRUPT_FILL_BYTE = 0x7e;

export enum UploadOutcome {
  Refused = 413,
}

export enum FixtureName {
  Video = 'video.mp4',
  CorruptVideo = 'corrupt-video.mp4',
  Pdf = 'pages.pdf',
  CorruptPdf = 'corrupt-pdf-page2.pdf',
  LongAudio = 'long-audio.wav',
}

export enum ProbeScenario {
  IgnoresTermination = 'ignoresTermination',
  HoldsOutput = 'holdsOutput',
  OversizedOutput = 'oversizedOutput',
  CorruptVideo = 'corruptVideo',
  CorruptPdf = 'corruptPdf',
}
