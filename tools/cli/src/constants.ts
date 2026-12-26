import { OutputTextKey } from '@akasha/core';

export enum JsonFileExtension {
  Json = '.json',
  JsonLines = '.jsonl',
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
  Watch = 'watch',
}

export enum ExportFileName {
  Manifest = 'manifest.json',
  Records = 'records.jsonl',
  EntitiesDirectory = 'entities',
}

export const MARKDOWN_EXTENSION = '.md';
export const EXPORT_PAGE_LIMIT = 1000;
export const EXPORT_MIN_PAGE_LIMIT = 1;
export const SHORT_IDENTIFIER_LENGTH = 8;
export const SLUG_MAX_LENGTH = 60;
export const ISO_DATE_LENGTH = 10;
export const TEMPORARY_DIRECTORY_PREFIX = '.akasha-export-';
export const PARTIAL_EXPORT_SUFFIX = '.partial.jsonl';
export const PARTIAL_REPAIR_SUFFIX = '.repair';
export const SLUG_SEPARATOR = '-';
export const NO_END_DATE_LABEL = 'present';
export const MEDIA_DOWNLOAD_CONCURRENCY = 4;
export const VERIFY_RATE_LIMIT_MAX_WAITS = 10;
export const RETRY_FAILED_FLAG = '--retry-failed';
export const VERSION_FLAG = '--version';

export const FAILURE_EXIT_CODE = 1;
export const WATCH_STORE_FILE = 'watch.json';
export const WATCH_PLAN_DIRECTORY = 'watch-plans';
export const WATCH_INTERVAL_MILLISECONDS = 60_000;
export const WATCH_INTAKE_MODEL = 'akasha-watch-folder';
export const WATCH_SNIFF_BYTES = 8192;
export const WATCH_SYSTEM_FILE_NAMES = ['.DS_Store', 'Icon\r'];
export const WATCH_APPLE_DOUBLE_PREFIX = '._';
export const WATCH_UNIDENTIFIED_BINARY_MIME = 'application/octet-stream';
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
export const LAUNCHCTL_NOT_LOADED_PATTERN = /No such process/;
export const NOT_IMPORTED_DETAIL_MAX_LENGTH = 200;
export const NOT_IMPORTED_RECORD_BATCH_SIZE = 100;
export const HELP_FLAG = '--help';
export const MEDIA_DIRECTORY = 'media';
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
export const EXTRACTION_PAGE_PHASE = OutputTextKey.ProgressPhaseReadingItems;
export const EXTRACTION_RETRY_PHASE = OutputTextKey.ProgressPhaseQueueingRetries;

export const PROGRESS_INTERVAL_MILLISECONDS = 5000;
export const PROGRESS_START_PHASE = OutputTextKey.ProgressPhaseStarting;
export const EXPORT_FETCH_PHASE = OutputTextKey.ProgressPhaseFetchingPages;
export const SECONDS_PER_MINUTE = 60;
export const MINUTES_PER_HOUR = 60;
export const CLOCK_DIGITS = 2;
export const UPLOAD_MEDIA_PHASE = OutputTextKey.ProgressPhaseUploadingMedia;
export const RENDITION_PHASE = OutputTextKey.ProgressPhasePreparingRenditions;
export const ATTACH_PHASE = OutputTextKey.ProgressPhaseAttachingMedia;
export const SEND_BATCHES_PHASE = OutputTextKey.ProgressPhaseSendingBatches;
export const RESTORE_PHASE = OutputTextKey.ProgressPhaseRestoringRecords;
export const VERIFY_PHASE = OutputTextKey.ProgressPhaseVerifyingSources;
export const RATE_LIMIT_PHASE = OutputTextKey.ProgressPhaseRateLimited;
export const MOVE_PHASE = OutputTextKey.ProgressPhaseMovingSources;
export const MEDIA_DOWNLOAD_PHASE = OutputTextKey.ProgressPhaseDownloadingMedia;
export const EXPORT_WRITE_PHASE = OutputTextKey.ProgressPhaseWritingExport;

export const NEVER_ABORTED_SIGNAL = new AbortController().signal;

export enum Platform {
  Macos = 'darwin',
}

export enum SecurityCommand {
  AddPassword = 'add-generic-password',
  FindPassword = 'find-generic-password',
  DeletePassword = 'delete-generic-password',
}

export enum ClaudeCommand {
  Version = '--version',
  Plugin = 'plugin',
  Marketplace = 'marketplace',
  Add = 'add',
  List = 'list',
  Install = 'install',
}

export const DEFAULT_URL = 'https://akasha.dhyegocalota.com.br';
export const CALLBACK_PATH = '/callback';
export const LOGIN_TIMEOUT_MILLISECONDS = 5 * 60 * 1000;
export const SESSION_LOCK_STALE_MILLISECONDS = 30 * 1000;
export const SESSION_LOCK_TIMEOUT_MILLISECONDS = 180 * 1000;
export const SESSION_LOG_FILE = 'session.log';
export const SESSION_LOG_MAX_BYTES = 256 * 1024;
export const SESSION_LOG_TAIL_LINES = 20;
export const SESSION_LOCK_RETRY_MILLISECONDS = 50;
export const SESSION_LOCK_HEARTBEATS_PER_STALE_WINDOW = 3;
export const SESSION_LOCK_DIRECTORY = ['.config', 'akasha'];
export const SESSION_LOCK_FILE = 'session.lock';
export const KEYCHAIN_SERVICE = 'akasha';
export const SECURITY_PROGRAM = '/usr/bin/security';
export const SECURITY_INTERACTIVE_FLAG = '-i';
export const SECURITY_SERVICE_FLAG = '-s';
export const SECURITY_ACCOUNT_FLAG = '-a';
export const SECURITY_UPDATE_FLAG = '-U';
export const SECURITY_HEXADECIMAL_DATA_FLAG = '-X';
export const SECURITY_PRINT_PASSWORD_FLAG = '-w';
export const SECURITY_ITEM_NOT_FOUND_STATUS = 44;
export const OPEN_PROGRAM = '/usr/bin/open';
export const CLAUDE_PROGRAM = 'claude';
export const PLUGIN_NAME = 'akasha@akasha';
export const MARKETPLACE_NAME = 'akasha';
export const MARKETPLACE_SOURCE = 'ruler96/akasha';
const WORD_SEPARATOR = ' ';
export const CLI_CLIENT_NAME = ['akasha', 'CLI'].join(WORD_SEPARATOR);
export const CLAUDE_PRODUCT_NAME = ['Claude', 'Code'].join(WORD_SEPARATOR);
export const BEARER_SCHEME = 'Bearer';
