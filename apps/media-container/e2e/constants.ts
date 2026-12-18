export const IMAGE_TAG = 'akasha-media-container:e2e';
export const CONTAINER_NAME_PREFIX = 'akasha-media-e2e';
export const CONTAINER_PORT = 8080;
export const FIRST_HOST_PORT = 18080;
export const PART_BYTES = 32 * 1024 * 1024;
export const MEBIBYTE = 1024 * 1024;
export const IMAGE_MAX_BYTES = 15 * MEBIBYTE;
export const POLL_INTERVAL_MILLISECONDS = 1000;
export const STATUS_TIMEOUT_MILLISECONDS = 30 * 60 * 1000;
export const MEMORY_UNITS: Record<string, number> = { B: 1 / MEBIBYTE, KiB: 1 / 1024, MiB: 1, GiB: 1024 };
export const MANIFEST_FILE_NAME = 'manifest.json';
export const STRESS_CONTAINER_COUNT = 3;
export const STRESS_FIXTURE = 'video-speech.mp4';
export const FILTER_FLAG = '--only';
export const STRESS_FLAG = '--stress';

export enum Platform {
  Amd64 = 'linux/amd64',
  Arm64 = 'linux/arm64',
}

export enum RenditionMime {
  Speech = 'audio/mpeg',
  Jpeg = 'image/jpeg',
  Png = 'image/png',
}

export enum PreparationStatus {
  Idle = 'idle',
  Running = 'running',
  Done = 'done',
  Failed = 'failed',
}
