import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { Domain, NotImportedReason, MediaType, Sensitivity } from '@akasha/core';

export const SERVER_DIRECTORY = resolve(import.meta.dirname, '..');

export const E2E_DIRECTORY = import.meta.dirname;

export const REPOSITORY_DIRECTORY = resolve(SERVER_DIRECTORY, '..', '..');

export const FIXTURES_FLAG = '--fixtures';

export const ONLY_FLAG = '--only';

export const TEXT_LAYER_FIXTURE = 'text-layer.pdf';

export const MIXED_FIXTURE = 'mixed.pdf';

export const TEXT_LAYER_MIN_PARTS = 50;

export const MIXED_SCANNED_PAGE_COUNT = 4;

export const BATCHED_FIXTURE = 'batched.pdf';

export const BATCHED_SCANNED_PAGE_COUNT = 105;

export const SCANNED_LONG_FIXTURE = 'scanned-long.pdf';

export const SCANNED_LONG_PAGE_COUNT = 105;

export const VOICE_NOTE_FIXTURE = 'voice-note.aac';

export const SPEECH_AAC_FIXTURE = 'fala.aac';

export const VOICE_NOTE_SPEECH_CHUNK_COUNT = 1;

export const MPEG_AUDIO_MIME = 'audio/mpeg';

export const SCANNED_IN_ZIP_FIXTURE = 'scanned-in-zip.zip';

export const SCANNED_LONG_PDF_FILE = 'scanned-long.pdf';

export const ANIMATED_GIF_FIXTURE = 'animated.gif';

export const ANIMATED_GIF_FRAME_COUNT = 12;

export const ANIMATED_GIF_TOTAL_FRAMES = 45;

export const COLORS_GIF_FIXTURE = 'colors.gif';

export const COLORS_GIF_FRAME_COUNT = 3;

export const PNG_MIME = 'image/png';

export const JPEG_MIME = 'image/jpeg';

export const PART_SEARCH_LIMIT = 100;

export const KEEP_FLAG = '--keep';

export const TOTALITY_FLAG = '--totality';

export const DESCENDANT_SOURCES_SQL = `WITH RECURSIVE descendants(id) AS (
  SELECT id FROM sources WHERE part_of_source_id = ?
  UNION SELECT s.id FROM sources s JOIN descendants d ON s.part_of_source_id = d.id
) SELECT id FROM descendants`;

export const TOTALITY_MANIFEST_FILE_NAME = 'totality-manifest.json';

export const INLINE_LABEL_SUFFIX = ' (inline text)';

export const INTAKE_UNSUPPORTED_MIME = 'font/woff2';

export const INTAKE_UNSUPPORTED_BYTES = Buffer.from('font');

export const INTAKE_BLANK_MIME = 'text/plain';

export const INTAKE_BLANK_BYTES = Buffer.from(' \n\t ');

export const INTAKE_UNSUPPORTED_REFERENCE = 'e2e-intake-unsupported';

export const INTAKE_BLANK_REFERENCE = 'e2e-intake-blank';

export const NOT_IMPORTED_FILE_NAME = 'foto-e2e.heic';

export const NOT_IMPORTED_MIME = 'image/heic';

export const NOT_IMPORTED_SIZE = 2048;

export const NOT_IMPORTED_REASON = NotImportedReason.NotSupportedYet;

export const NOT_IMPORTED_SHA256 = createHash('sha256').update(NOT_IMPORTED_FILE_NAME).digest('hex');

export const MANIFEST_FILE_NAME = 'manifest.json';

export const STATE_PREFIX = 'akasha-e2e-';

export const SAMPLE_INTERVAL_MILLISECONDS = 1000;

export const STATUS_POLL_MILLISECONDS = 1000;

export const SERVER_START_ATTEMPTS = 180;

export const STATUS_POLL_ATTEMPTS = 1800;

export const MEBIBYTE = 1024 * 1024;

export const KIBIBYTE = 1024;

export const MILLISECONDS_PER_SECOND = 1000;

export const STAT_UNITS: Record<string, number> = { B: 1 / MEBIBYTE, KiB: 1 / KIBIBYTE, MiB: 1, GiB: KIBIBYTE };

export const WORKERD_COMMAND = 'workerd';

export const BOX = { slug: 'e2e', name: 'E2E', domain: Domain.Work, sensitivity: Sensitivity.Personal };

export const ORIGINAL_DATE = '2026-03-04';

export const MARKER_TERM = 'extrato';

export const SEARCH_LIMIT = 50;

export const JSON_TYPE = 'application/json';

export const EVENT_DATA_PREFIX = 'data:';

export type ManifestEntry = { file: string; mime: string; size: number };

export type TotalityEntry = { sourceType: MediaType; file: string | null; mime: string; lastPartTerm?: string };

export type Fixture = {
  sourceType: MediaType;
  file: string | null;
  mime: string;
  size: number;
  sha256: string | null;
  lastPartTerm?: string;
};

export type MediaFixture = Fixture & { file: string; sha256: string };

export type Toolbox = { call: (input: { name: string; args: Record<string, unknown> }) => Promise<unknown>; ownerId: string };

export type FileReport = {
  file: string;
  sourceType: MediaType;
  size: number;
  importToDoneSeconds: number;
  renditions: number;
  statuses: Record<string, number>;
  preparation: string;
  searchVerified: boolean;
  parts: number;
  partSearchVerified: boolean;
  lastPartSearchVerified: boolean | null;
  renditionMimes: Record<string, number>;
  jobReasons: Record<string, string>;
  workerPeakMebibytes: number;
  containerPeakMebibytes: number;
};

export const FIXTURE_FILES = [
  'video-speech.mp4',
  'screen-silent.mp4',
  'scanned.pdf',
  'photo.heic',
  'noise-25mb.png',
  'audio-40min.wav',
  TEXT_LAYER_FIXTURE,
  MIXED_FIXTURE,
  BATCHED_FIXTURE,
  SCANNED_LONG_FIXTURE,
];

export type IntakeContract = {
  unsupportedSha256: string;
  outcome: string;
  sourceId: string | null;
  refusedMedia: { sha256: string; reason: string }[];
  blankJobs: { status: string; reason: string | null }[];
};
