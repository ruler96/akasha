export enum Platform {
  Macos = 'darwin',
  Linux = 'linux',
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
export const HTTP_OK = 200;
export const LOST_RESPONSE_MESSAGE =
  'The token request timed out and its retry was refused, so the session may have been rotated by a lost response: run `akasha login` to sign in again';
export const SESSION_LOCK_HEARTBEAT_MESSAGE =
  'The session lock could not be renewed while this command ran, so another command may have taken it: run the command again';
export const SESSION_LOG_FILE = 'session.log';
export const SESSION_LOG_MAX_BYTES = 256 * 1024;
export const SESSION_LOG_TAIL_LINES = 20;
export const SESSION_LOCK_RETRY_MILLISECONDS = 50;
export const SESSION_LOCK_HEARTBEATS_PER_STALE_WINDOW = 3;
export const SESSION_LOCK_DIRECTORY = ['.config', 'akasha'];
export const SESSION_LOCK_FILE = 'session.lock';
export const NO_HOME_DIRECTORY_MESSAGE = 'No home directory: set HOME to a writable directory, the session lock lives under it';
export const SESSION_LOCK_TIMEOUT_MESSAGE = 'Another akasha process is refreshing the session; try again in a moment';
export const STATE_BYTES = 16;
export const VERIFIER_BYTES = 32;
export const HTTP_NOT_FOUND = 404;
export const CALLBACK_DONE_PAGE = '<!doctype html><title>akasha</title><p>Signed in. You can close this tab.';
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
export const MARKETPLACE_SOURCE = 'dhyegocalota/akasha';
export const TOOL_ARGUMENTS_NONE = {};
export const SESSION_ENDED_MESSAGE = 'The session has ended and cannot be renewed: run `akasha login` to sign in again';
export const NOT_SIGNED_IN_MESSAGE = 'Not signed in: run `akasha login`, or set AKASHA_URL and AKASHA_TOKEN';
export const UNSUPPORTED_PLATFORM_MESSAGE =
  'Signing in stores the refresh token in the macOS Keychain, which is not available here: set AKASHA_URL and AKASHA_TOKEN instead';
export const MEDIA_REQUEST_TIMEOUT_MILLISECONDS = 120 * 1000;
export const MEDIA_TRANSFER_FLOOR_BYTES_PER_SECOND = 125 * 1000;
export const OPEN_BROWSER_FAILED_MESSAGE = 'Could not open the browser: open the address printed above by hand';
export const CLI_CLIENT_NAME = 'akasha CLI';
