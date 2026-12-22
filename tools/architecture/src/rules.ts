import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

export enum Rule {
  Import = 'import',
  ForbiddenApi = 'forbidden-api',
  SystemDefault = 'system-default',
  SqlNow = 'sql-now',
}

export type Violation = { file: string; rule: Rule; detail: string };

export type AllowEntry = { file: string; rule: Rule; detail: string; adr: string };

export type Report = { unallowed: Violation[]; staleEntries: AllowEntry[] };

const SOURCE_ROOTS = ['apps', 'libs', 'tools'];
const SOURCE_PATTERN = /\.ts$/;
const TEST_PATTERN = /\.test\.ts$|\/test\//;
const COMMENT_PATTERN = /^\s*(\/\/|\*|\/\*)/;
const IMPORT_PATTERN = /(?:import|export)\s[^'"`]*?from\s+['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;
const ADAPTER_FILE_PATTERN = /(-adapters?|-client|-container|-blob-store|command-runner)\.ts$/;
const COMPOSITION_ROOTS = ['apps/server/src/index.ts', 'apps/server/src/config.ts', 'apps/server/e2e/worker.ts'];
const FORBIDDEN_API_SCOPE = ['libs/', 'apps/', 'tools/cli/'];
const SYSTEM_DEFAULT_ROOTS = [...COMPOSITION_ROOTS, 'apps/server/src/brain-store.ts'];
const SYSTEM_DEFAULT_PATTERN = /\b\w+ = system[A-Z]\w*(?=\s*[,})])/g;
const SQL_NOW_LITERAL = "'now'";
const CORE_DIRECTORY = 'libs/core';
const ADAPTER_PACKAGE_PREFIXES = ['libs/', 'apps/'];
const PRODUCT_LIB_PREFIX = 'libs/';
const APP_PREFIX = 'apps/';
const TOOL_PREFIX = 'tools/';
const WORKSPACE_SCOPE = '@akasha/';
const CLIENT_DIRECTORY = 'libs/client';
const RUNTIME_NEUTRAL_DIRECTORIES = [CORE_DIRECTORY, CLIENT_DIRECTORY];
const RUNTIME_FORBIDDEN_MODULE_PREFIXES = ['node:', 'cloudflare:'];

const FORBIDDEN_APIS: Record<string, RegExp> = {
  fetch: /(?<![\w.])(?:(?:window|globalThis|self)\.)?fetch\(/,
  setTimeout: /(?<![\w.])setTimeout\(/,
  setInterval: /(?<![\w.])setInterval\(/,
  'Date.now': /\bDate\.now\(/,
  'new Date()': /\bnew Date\(\)/,
  'Math.random': /\bMath\.random\(/,
  randomUUID: /\brandomUUID\(/,
  'performance.now': /\bperformance\.now\(/,
  'process.env': /\bprocess\.env\b/,
  'env binding': /\benv\.[A-Z][A-Z_]+\b/,
};

function packageDirOf({ file }: { file: string }): string {
  const [root, name] = file.split('/');
  return `${root}/${name}`;
}

function isCompositionOrAdapter({ file }: { file: string }): boolean {
  return COMPOSITION_ROOTS.includes(file) || ADAPTER_FILE_PATTERN.test(file);
}

function isForbiddenApiScope({ file }: { file: string }): boolean {
  return FORBIDDEN_API_SCOPE.some((prefix) => file.startsWith(prefix)) && !TEST_PATTERN.test(file) && !isCompositionOrAdapter({ file });
}

function isSystemDefaultScope({ file }: { file: string }): boolean {
  return !TEST_PATTERN.test(file) && !SYSTEM_DEFAULT_ROOTS.includes(file);
}

function isSqlNowScope({ file }: { file: string }): boolean {
  return (file.startsWith('libs/') || file.startsWith('apps/')) && !TEST_PATTERN.test(file);
}

function specifiersOf({ text }: { text: string }): string[] {
  return [...text.matchAll(IMPORT_PATTERN)].map((match) => match[1] ?? match[2] ?? match[3] ?? '');
}

function targetOf({
  file,
  specifier,
  packageDirs,
}: {
  file: string;
  specifier: string;
  packageDirs: Record<string, string>;
}): string | null {
  if (specifier.startsWith('.')) return packageDirOf({ file: normalize(join(dirname(file), specifier)) });
  if (!specifier.startsWith(WORKSPACE_SCOPE)) return null;
  const [name] = specifier.slice(WORKSPACE_SCOPE.length).split('/');
  return packageDirs[name ?? ''] ?? null;
}

function isDeepWorkspaceImport({ specifier }: { specifier: string }): boolean {
  return specifier.startsWith(WORKSPACE_SCOPE) && specifier.slice(WORKSPACE_SCOPE.length).includes('/');
}

function importBreaksRule({ source, target, specifier }: { source: string; target: string; specifier: string }): boolean {
  if (source === target) return false;
  if (source === CORE_DIRECTORY) return true;
  if (source.startsWith(PRODUCT_LIB_PREFIX)) return target !== CORE_DIRECTORY;
  if (source.startsWith(APP_PREFIX)) return !target.startsWith(PRODUCT_LIB_PREFIX);
  if (source.startsWith(TOOL_PREFIX)) return !target.startsWith(PRODUCT_LIB_PREFIX) || isDeepWorkspaceImport({ specifier });
  return true;
}

export function importViolationsOf({
  file,
  text,
  packageDirs = DEFAULT_PACKAGE_DIRS,
}: {
  file: string;
  text: string;
  packageDirs?: Record<string, string>;
}): Violation[] {
  const source = packageDirOf({ file });
  return specifiersOf({ text }).flatMap((specifier) => {
    if (RUNTIME_NEUTRAL_DIRECTORIES.includes(source) && RUNTIME_FORBIDDEN_MODULE_PREFIXES.some((prefix) => specifier.startsWith(prefix))) {
      return [{ file, rule: Rule.Import, detail: specifier }];
    }
    const target = targetOf({ file, specifier, packageDirs });
    if (target === null) return [];
    if (!importBreaksRule({ source, target, specifier })) return [];
    return [{ file, rule: Rule.Import, detail: specifier }];
  });
}

export function forbiddenApiViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!isForbiddenApiScope({ file })) return [];
  const codeLines = text.split('\n').filter((line) => !COMMENT_PATTERN.test(line));
  return Object.entries(FORBIDDEN_APIS)
    .filter(([, pattern]) => codeLines.some((line) => pattern.test(line)))
    .map(([api]) => ({ file, rule: Rule.ForbiddenApi, detail: api }));
}

export function systemDefaultViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!isSystemDefaultScope({ file })) return [];
  const codeText = text
    .split('\n')
    .filter((line) => !COMMENT_PATTERN.test(line))
    .join('\n');
  return [...codeText.matchAll(SYSTEM_DEFAULT_PATTERN)].map(([detail]) => ({ file, rule: Rule.SystemDefault, detail }));
}

export function sqlNowViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!isSqlNowScope({ file })) return [];
  const codeText = text
    .split('\n')
    .filter((line) => !COMMENT_PATTERN.test(line))
    .join('\n');
  return codeText.includes(SQL_NOW_LITERAL) ? [{ file, rule: Rule.SqlNow, detail: SQL_NOW_LITERAL }] : [];
}

export const DEFAULT_PACKAGE_DIRS: Record<string, string> = {
  core: 'libs/core',
  client: 'libs/client',
  'jev-client': 'libs/jev-client',
  'media-preparer': 'libs/media-preparer',
  cli: 'tools/cli',
  server: 'apps/server',
};

function sourceFilesOf({ root }: { root: string }): string[] {
  return SOURCE_ROOTS.flatMap((sourceRoot) => {
    const directory = join(root, sourceRoot);
    if (!existsSync(directory)) return [];
    return readdirSync(directory, { recursive: true, encoding: 'utf8' })
      .filter((name) => SOURCE_PATTERN.test(name) && !TEST_PATTERN.test(name) && !name.includes('node_modules') && !name.includes('/dist/'))
      .filter((name) => statSync(join(directory, name)).isFile())
      .map((name) => `${sourceRoot}/${name}`);
  });
}

function packageDirsOf({ root }: { root: string }): Record<string, string> {
  return SOURCE_ROOTS.flatMap((sourceRoot) => {
    const directory = join(root, sourceRoot);
    if (!existsSync(directory)) return [];
    return readdirSync(directory, { encoding: 'utf8' }).flatMap((name) => {
      const manifest = join(directory, name, 'package.json');
      if (!existsSync(manifest)) return [];
      const { name: packageName } = JSON.parse(readFileSync(manifest, 'utf8')) as { name: string };
      return [[packageName.replace(WORKSPACE_SCOPE, ''), `${sourceRoot}/${name}`] as const];
    });
  }).reduce<Record<string, string>>((all, [name, dir]) => ({ ...all, [name]: dir }), {});
}

function allowKeyOf({ file, rule, detail }: { file: string; rule: Rule; detail: string }): string {
  return `${file}|${rule}|${detail}`;
}

export function checkRepository({ root }: { root: string }): Report {
  const packageDirs = packageDirsOf({ root });
  const violations = sourceFilesOf({ root }).flatMap((file) => {
    const text = readFileSync(join(root, file), 'utf8');
    return [
      ...importViolationsOf({ file, text, packageDirs }),
      ...forbiddenApiViolationsOf({ file, text }),
      ...systemDefaultViolationsOf({ file, text }),
      ...sqlNowViolationsOf({ file, text }),
    ];
  });
  const allowList = JSON.parse(readFileSync(join(root, 'tools/architecture/allow-list.json'), 'utf8')) as AllowEntry[];
  const allowed = new Set(allowList.map(allowKeyOf));
  const found = new Set(violations.map(allowKeyOf));
  return {
    unallowed: violations.filter((violation) => !allowed.has(allowKeyOf(violation))),
    staleEntries: allowList.filter((entry) => !found.has(allowKeyOf(entry))),
  };
}
