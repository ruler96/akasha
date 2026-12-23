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
  Watch = 'watch',
}

export enum ExportFileName {
  Manifest = 'manifest.json',
  Records = 'records.jsonl',
  EntitiesDirectory = 'entities',
}

export const MARKDOWN_EXTENSION = '.md';
export const EXPORT_PAGE_LIMIT = 1000;
export const SHORT_IDENTIFIER_LENGTH = 8;
export const SLUG_MAX_LENGTH = 60;
export const ISO_DATE_LENGTH = 10;
export const TEMPORARY_DIRECTORY_PREFIX = '.akasha-export-';
export const PARTIAL_EXPORT_SUFFIX = '.partial.jsonl';
export const PARTIAL_REPAIR_SUFFIX = '.repair';
export const PARTIAL_EXPORT_UNREADABLE_MESSAGE =
  'Partial export is unreadable: delete it, or run the export without --resume to start over';
export const SLUG_SEPARATOR = '-';
export const NO_END_DATE_LABEL = 'present';
export const HTTP_NOT_FOUND = 404;
export const HTTP_UNPROCESSABLE = 422;
export const JSON_CONTENT_TYPE = 'application/json';
export const UPLOADS_SEGMENT = 'uploads';
export const MEDIA_DOWNLOAD_CONCURRENCY = 4;
export const VERIFY_RATE_LIMIT_MAX_WAITS = 10;
export const EXPORT_USAGE = 'usage: akasha export --out <directory> [--force] [--with-media] [--resume]';
export const IMPORT_USAGE =
  'usage: akasha import (--plan <plan.jsonl> [--boxes <boxes.json>] [--on-floor-above-box suggested|fail] | --from-export <directory>) [--dry-run] [--max-verify-usd <amount>] [--prepare-locally]';
export const RETRY_FAILED_FLAG = '--retry-failed';
export const EXTRACTION_USAGE = `usage: akasha extraction [${RETRY_FAILED_FLAG}]`;
export const MOVE_USAGE = 'usage: akasha move --to <box> (--source-id <id> | --reference <external reference>)...';
export const WATCH_USAGE =
  'usage: akasha watch add <folder> --box <slug> | akasha watch run [--once] | akasha watch status | akasha watch install';
export const WATCH_STORE_FILE = 'watch.json';
export const WATCH_PLAN_DIRECTORY = 'watch-plans';
export const WATCH_INTERVAL_MILLISECONDS = 60_000;
export const WATCH_INTAKE_MODEL = 'akasha-watch-folder';
export const WATCH_SNIFF_BYTES = 8192;
export const WATCH_SYSTEM_FILE_NAMES = ['.DS_Store', 'Icon\r'];
export const WATCH_APPLE_DOUBLE_PREFIX = '._';
export const WATCH_UNIDENTIFIED_BINARY_MIME = 'application/octet-stream';
export const WATCH_UNKNOWN_BINARY_DETAIL = 'unknown binary content';
export const WATCH_HIDDEN_FOLDER_PREFIX = '.';
export const WATCH_SCAN_CONCURRENCY = 8;
export const WATCH_LAUNCH_AGENT_LABEL = 'dev.akasha.watch';
export const WATCH_LAUNCH_AGENTS_SUBPATH = ['Library', 'LaunchAgents'];
export const WATCH_LOG_SUBPATH = ['Library', 'Logs'];
export const WATCH_LOG_FILE_NAME = 'akasha-watch.log';
export const LEGACY_SEEN_SIZE = -1;
export const LEGACY_SEEN_MODIFIED_AT = -1;
export const LAUNCHCTL_COMMAND = 'launchctl';
export const LAUNCHCTL_DOMAIN_PREFIX = 'gui/';
export const LAUNCHCTL_NOT_LOADED_MARKER = 'No such process';
export const WATCH_UNLOADED_STEP = 'unloaded the running watch agent';
export const WATCH_NOT_LOADED_STEP = 'no running watch agent to unload';
export const NOT_IMPORTED_DETAIL_MAX_LENGTH = 200;
export const NOT_IMPORTED_RECORD_BATCH_SIZE = 100;
export const VERIFY_USAGE = 'usage: akasha verify --box <slug> [--dry-run] [--include-unrecorded]';
export const LOGIN_USAGE = 'usage: akasha login [--url <address>]';
export const LOGOUT_USAGE = 'usage: akasha logout';
export const WHOAMI_USAGE = 'usage: akasha whoami';
export const SETUP_USAGE = 'usage: akasha setup [--marketplace <repository or path>] [--url <address>]';
export const HELP_FLAG = '--help';
export const USAGE = `${EXPORT_USAGE}\n       ${IMPORT_USAGE}\n       ${VERIFY_USAGE}\n       ${EXTRACTION_USAGE}\n       ${MOVE_USAGE}\n       ${LOGIN_USAGE}\n       ${LOGOUT_USAGE}\n       ${WHOAMI_USAGE}\n       ${SETUP_USAGE}`;
export const MEDIA_DIRECTORY = 'media';
export const MEDIA_ROUTE_SEGMENT = 'media';
export const STATE_FILE_SUFFIX = '.state.json';
export const EXPORT_STATE_FILE = 'import.state.json';
export const STATE_SEPARATOR = '#';
export const STATE_INDENT = 2;
export const JSON_LINES_SEPARATOR = '\n';
export const RESTORE_BATCH_KEY_PREFIX = 'restore-batch-';
export const RENDITION_DIRECTORY_PREFIX = 'akasha-renditions-';
export const INLINE_TEXT_MAX_BYTES = 256 * 1024;
export const IMPORT_FILE_MAX_BYTES = 64 * 1024 * 1024;
export const ATTACHMENT_SHA256_MAX_COUNT = 20;
export const ATTACH_ATTACHMENTS_MAX_COUNT = 50;
export const EXTRACTION_PAGE_PHASE = 'reading items';
export const EXTRACTION_RETRY_PHASE = 'queueing retries';

export const PROGRESS_INTERVAL_MILLISECONDS = 5000;
export const PROGRESS_START_PHASE = 'starting';
export const EXPORT_FETCH_PHASE = 'fetching pages';
export const SECONDS_PER_MINUTE = 60;
export const MINUTES_PER_HOUR = 60;
export const CLOCK_DIGITS = 2;
export const UPLOAD_MEDIA_PHASE = 'uploading media';
export const RENDITION_PHASE = 'preparing renditions';
export const ATTACH_PHASE = 'attaching media';
export const SEND_BATCHES_PHASE = 'sending batches';
export const RESTORE_PHASE = 'restoring records';
export const VERIFY_PHASE = 'verifying sources';
export const RATE_LIMIT_PHASE = 'rate limited';
export const MOVE_PHASE = 'moving sources';
export const MEDIA_DOWNLOAD_PHASE = 'downloading media';
export const EXPORT_WRITE_PHASE = 'writing export folder';
