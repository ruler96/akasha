import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium, type BrowserContext } from 'playwright-core';
import { PACKAGE_RUNNER } from './constants';

const EXTENSION_PACKAGE = '@akasha/chrome-extension';
const EXTENSION_BUILD_SCRIPT = 'build';
const EXTENSION_DIST = resolve(import.meta.dirname, '../../../apps/chrome-extension/dist');
const EXTENSION_DIRECTORY = 'extension';
const MANIFEST_FILE = 'manifest.json';
const POPUP_FILE = 'popup.html';
const EXTENSION_SCHEME = 'chrome-extension';
const DEVELOPMENT_ORIGIN = 'http://localhost:8789';
const BUNDLE_SUFFIX = '.js';
const REDIRECT_HOST_SUFFIX = '.chromiumapp.org';
const RSA_MODULUS_BITS = 2048;
const IDENTIFIER_BYTES = 16;
const HEX_RADIX = 16;
const LETTER_A_CODE = 'a'.charCodeAt(0);
const MANIFEST_INDENT = 2;
const BROWSER_CHANNEL = 'chromium';
const DISABLE_EXTENSIONS_ARGUMENT = '--disable-extensions';
const DISABLE_LOAD_EXTENSION_FEATURE = '--disable-features=DisableLoadExtensionCommandLineSwitch';

export type ExtensionIdentity = { publicKey: Buffer; identifier: string };

export function extensionIdentityOf(): ExtensionIdentity {
  const { publicKey } = generateKeyPairSync('rsa', {
    modulusLength: RSA_MODULUS_BITS,
    publicKeyEncoding: { type: 'spki', format: 'der' },
    privateKeyEncoding: { type: 'pkcs8', format: 'der' },
  });
  const digest = createHash('sha256').update(publicKey).digest().subarray(0, IDENTIFIER_BYTES);
  const identifier = Array.from(digest.toString('hex'), (nibble) => String.fromCharCode(LETTER_A_CODE + parseInt(nibble, HEX_RADIX))).join(
    '',
  );
  return { publicKey, identifier };
}

export function buildExtension({
  directory,
  publicKey,
  akashaOrigin,
}: {
  directory: string;
  publicKey: Buffer;
  akashaOrigin: string;
}): string {
  execFileSync(PACKAGE_RUNNER, ['--filter', EXTENSION_PACKAGE, EXTENSION_BUILD_SCRIPT], { stdio: ['ignore', 'ignore', 'inherit'] });
  const extensionDirectory = join(directory, EXTENSION_DIRECTORY);
  cpSync(EXTENSION_DIST, extensionDirectory, { recursive: true });
  readdirSync(extensionDirectory)
    .filter((fileName) => fileName.endsWith(BUNDLE_SUFFIX) || fileName === MANIFEST_FILE)
    .forEach((fileName) => {
      const filePath = join(extensionDirectory, fileName);
      writeFileSync(filePath, readFileSync(filePath, 'utf8').replaceAll(DEVELOPMENT_ORIGIN, akashaOrigin));
    });
  const manifestPath = join(extensionDirectory, MANIFEST_FILE);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Record<string, unknown>;
  writeFileSync(manifestPath, JSON.stringify({ ...manifest, key: publicKey.toString('base64') }, null, MANIFEST_INDENT));
  return extensionDirectory;
}

export function popupAddressOf({ identifier }: { identifier: string }): string {
  return `${EXTENSION_SCHEME}://${identifier}/${POPUP_FILE}`;
}

export function redirectAddressOf({ identifier }: { identifier: string }): string {
  return `https://${identifier}${REDIRECT_HOST_SUFFIX}/`;
}

export async function openExtensionBrowser({
  extensionDirectory,
  profileDirectory,
}: {
  extensionDirectory: string;
  profileDirectory: string;
}): Promise<BrowserContext> {
  return chromium.launchPersistentContext(profileDirectory, {
    channel: BROWSER_CHANNEL,
    headless: true,
    ignoreDefaultArgs: [DISABLE_EXTENSIONS_ARGUMENT],
    args: [`--disable-extensions-except=${extensionDirectory}`, `--load-extension=${extensionDirectory}`, DISABLE_LOAD_EXTENSION_FEATURE],
  });
}
