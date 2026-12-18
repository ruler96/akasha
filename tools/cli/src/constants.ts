export enum EnvironmentVariable {
  Url = 'AKASHA_URL',
  Token = 'AKASHA_TOKEN',
  KeychainService = 'AKASHA_KEYCHAIN_SERVICE',
  OpenProgram = 'AKASHA_OPEN_PROGRAM',
}

export enum Command {
  Export = 'export',
  Import = 'import',
  Login = 'login',
  Logout = 'logout',
  Whoami = 'whoami',
  Setup = 'setup',
  Verify = 'verify',
  Extraction = 'extraction',
  Move = 'move',
}

export enum ExportFileName {
  Manifest = 'manifest.json',
  Records = 'records.jsonl',
  EntitiesDirectory = 'entities',
}

export const MARKDOWN_EXTENSION = '.md';
export const FILE_MODE = 0o600;
export const DIRECTORY_MODE = 0o700;
export const EXPORT_PAGE_LIMIT = 100;
export const SHORT_IDENTIFIER_LENGTH = 8;
export const SLUG_MAX_LENGTH = 60;
export const ISO_DATE_LENGTH = 10;
export const TEMPORARY_DIRECTORY_PREFIX = '.akasha-export-';
export const MCP_ACCEPT_HEADER = 'application/json, text/event-stream';
export const EVENT_STREAM_TYPE = 'text/event-stream';
export const EVENT_DATA_PREFIX = 'data: ';
export const SLUG_SEPARATOR = '-';
export const NO_END_DATE_LABEL = 'present';
export const LINE_SEPARATOR = '\n';
export const HTTP_UNAUTHORIZED = 401;
export const HTTP_NOT_FOUND = 404;
export const HTTP_UNPROCESSABLE = 422;
export const HTTP_TOO_MANY_REQUESTS = 429;
export const HTTP_SERVER_ERROR = 500;
export const SERVER_ERROR_MAX_RETRIES = 3;
export enum HttpMethod {
  Put = 'PUT',
}
export const JSON_CONTENT_TYPE = 'application/json';
export const UPLOADS_SEGMENT = 'uploads';
export const RETRY_AFTER_HEADER = 'retry-after';
export const RATE_LIMIT_BASE_DELAY_MILLISECONDS = 2 * 1000;
export const RATE_LIMIT_MAX_DELAY_MILLISECONDS = 60 * 1000;
export const RATE_LIMIT_MAX_RETRIES = 12;
export const MEDIA_DOWNLOAD_CONCURRENCY = 4;
export const EXPORT_USAGE = 'usage: akasha export --out <directory> [--force] [--with-media]';
export const IMPORT_USAGE =
  'usage: akasha import (--plan <plan.jsonl> [--boxes <boxes.json>] [--on-floor-above-box suggested|fail] | --from-export <directory>) [--dry-run] [--max-verify-usd <amount>]';
export const EXTRACTION_USAGE = 'usage: akasha extraction';
export const MOVE_USAGE = 'usage: akasha move --to <box> (--source-id <id> | --reference <external reference>)...';
export const VERIFY_USAGE = 'usage: akasha verify --box <slug> [--dry-run] [--include-unrecorded]';
export const LOGIN_USAGE = 'usage: akasha login [--url <address>]';
export const SETUP_USAGE = 'usage: akasha setup [--marketplace <repository or path>] [--url <address>]';
export const HELP_FLAG = '--help';
export const USAGE = `${EXPORT_USAGE}\n       ${IMPORT_USAGE}\n       ${VERIFY_USAGE}\n       ${EXTRACTION_USAGE}\n       ${MOVE_USAGE}\n       ${LOGIN_USAGE}\n       akasha logout\n       akasha whoami\n       ${SETUP_USAGE}`;
export const MEDIA_DIRECTORY = 'media';
export const MEDIA_ROUTE_SEGMENT = 'media';
export const STATE_FILE_SUFFIX = '.state.json';
export const EXPORT_STATE_FILE = 'import.state.json';
export const STATE_SEPARATOR = '#';
export const STATE_INDENT = 2;
export const JSON_LINES_SEPARATOR = '\n';
export const RESTORE_BATCH_KEY_PREFIX = 'restore-batch-';
export enum MediaMime {
  Mp3 = 'audio/mpeg',
  Png = 'image/png',
  Jpeg = 'image/jpeg',
  Pdf = 'application/pdf',
  Heic = 'image/heic',
  Heif = 'image/heif',
  Tiff = 'image/tiff',
  Text = 'text/plain',
}

export const CONVERTIBLE_IMAGE_MIMES: string[] = [MediaMime.Heic, MediaMime.Heif, MediaMime.Tiff];

export const SPEECH_CHUNK_SECONDS = 10 * 60;
export const SPEECH_SAMPLE_RATE = 16_000;
export const SPEECH_BITRATE = '32k';
export const SPEECH_CHANNELS = 1;
export const SPEECH_CHUNK_NAME_PATTERN = 'speech-%03d.mp3';
export const AUDIO_DIRECT_MAX_BYTES = 20 * 1024 * 1024;
export const VIDEO_MIME_PREFIX = 'video/';
export const AUDIO_MIME_PREFIX = 'audio/';
export const PDF_RENDER_DPI = 150;
export const PDF_TEXT_PROBE_PAGES = 3;
export const PDF_PAGE_NAME_PREFIX = 'page';
export const RENDITION_DIRECTORY_PREFIX = 'akasha-renditions-';
export const JPEG_NAME = 'converted.jpg';
export const JPEG_NAME_PREFIX = 'converted';
export const KEYFRAME_INTERVAL_SECONDS = 30;
export const KEYFRAME_MAX_COUNT = 40;
export const KEYFRAME_MAX_WIDTH = 1280;
export const KEYFRAME_NAME_PREFIX = 'frame';
export const KEYFRAME_NAME_DIGITS = 3;
export const KEYFRAME_QUALITY = 4;
export const SPEECH_NAME_PREFIX = 'speech-';
export const FFPROBE_FLAGS = ['-v', 'error'];
export const DURATION_PROBE_ENTRY = 'format=duration';
export const AUDIO_PROBE_ENTRY = 'stream=index';
export const CSV_VALUE_ONLY = 'csv=p=0';
export const FFMPEG_FLAGS = ['-hide_banner', '-loglevel', 'error', '-y'];
export const OVERSIZED_TEXT_POINTER_PREFIX = 'Full text is in the attached text file, sha256 ';
export const INLINE_TEXT_MAX_BYTES = 256 * 1024;
export const ATTACHMENT_SHA256_MAX_COUNT = 20;
export const ATTACH_ATTACHMENTS_MAX_COUNT = 50;
export const NO_REASON_LABEL = 'no reason given';
export const SERVER_DETAIL_MAX_CHARACTERS = 300;
export const REDACTED_TEXT = '[redacted]';
export const BEARER_TOKEN_PATTERN = /Bearer\s+\S+/gi;
export const ACCESS_TOKEN_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+/g;
