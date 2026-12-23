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
export const SESSION_LOG_FILE = 'session.log';
export const SESSION_LOG_MAX_BYTES = 256 * 1024;
export const SESSION_LOG_TAIL_LINES = 20;
export const SESSION_LOCK_RETRY_MILLISECONDS = 50;
export const SESSION_LOCK_HEARTBEATS_PER_STALE_WINDOW = 3;
export const SESSION_LOCK_DIRECTORY = ['.config', 'akasha'];
export const SESSION_LOCK_FILE = 'session.lock';
export const STATE_BYTES = 16;
export const VERIFIER_BYTES = 32;
export const HTTP_NOT_FOUND = 404;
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
export const MEDIA_REQUEST_TIMEOUT_MILLISECONDS = 120 * 1000;
export const MEDIA_TRANSFER_FLOOR_BYTES_PER_SECOND = 125 * 1000;
const WORD_SEPARATOR = ' ';
export const CLI_CLIENT_NAME = ['akasha', 'CLI'].join(WORD_SEPARATOR);
export const CLAUDE_PRODUCT_NAME = ['Claude', 'Code'].join(WORD_SEPARATOR);
export const BEARER_SCHEME = 'Bearer';
export const HTML_CONTENT_TYPE = 'text/html; charset=utf-8';
