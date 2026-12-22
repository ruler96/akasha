import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, normalize } from 'node:path';
import ts from 'typescript-ast';
import { parse as parseToml } from 'smol-toml';
import { REGISTERED_PROCESSOR_HOSTS } from '../../../libs/core/src/external-processors';

export enum Rule {
  Import = 'import',
  ForbiddenApi = 'forbidden-api',
  SystemDefault = 'system-default',
  SqlNow = 'sql-now',
  Network = 'network',
  Host = 'host',
  Processor = 'processor',
}

export enum UrlProtocol {
  Http = 'http:',
  Https = 'https:',
}

export enum LoopbackHost {
  Localhost = 'localhost',
  Ipv4Loopback = '127.0.0.1',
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
const NETWORK_GLOBALS = ['fetch', 'WebSocket', 'XMLHttpRequest', 'EventSource'];
const NETWORK_METHODS = ['sendBeacon'];
const NETWORK_MODULES = ['node:http', 'node:https', 'node:net', 'node:tls', 'node:dgram', 'node:http2'];
const NETWORK_ADAPTER_DIRECTORIES = ['libs/jev-client', 'libs/free-port'];
const HOST_SCOPE_PREFIXES = ['apps/server/src/', 'libs/'];
const WRANGLER_CONFIG_PATTERN = /^wrangler(\.[\w-]+)?\.toml$/;
const PROCESSOR_MODULE = '@akasha/jev-client';
const PROCESSOR_ADAPTER_FILES = ['apps/server/src/typesafe-jev-verifier.ts', 'tools/benchmark/src/run-jev-benchmark.ts'];
const URL_VARIABLE_SUFFIX = '_URL';
const PROCESSOR_ADAPTER_DIRECTORIES = ['libs/jev-client/'];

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

function sourceOf({ file, text }: { file: string; text: string }): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

function descendantsOf({ node }: { node: ts.Node }): ts.Node[] {
  const children: ts.Node[] = [];
  ts.forEachChild(node, (child) => {
    children.push(child);
  });
  return children.flatMap((child) => [child, ...descendantsOf({ node: child })]);
}

function isValueReferenceOf({ identifier }: { identifier: ts.Identifier }): boolean {
  const parent = identifier.parent;
  if (ts.isTypeQueryNode(parent)) return false;
  if (ts.isPropertyAccessExpression(parent) && parent.name === identifier) return false;
  if (ts.isPropertyAssignment(parent) && parent.name === identifier) return false;
  if (ts.isMethodDeclaration(parent) && parent.name === identifier) return false;
  return true;
}

function networkUseOf({ node }: { node: ts.Node }): string[] {
  if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
    return NETWORK_MODULES.includes(node.moduleSpecifier.text) ? [node.moduleSpecifier.text] : [];
  }
  if (ts.isIdentifier(node)) {
    return NETWORK_GLOBALS.includes(node.text) && isValueReferenceOf({ identifier: node }) ? [node.text] : [];
  }
  if (ts.isPropertyAccessExpression(node)) {
    return NETWORK_METHODS.includes(node.name.text) ? [node.name.text] : [];
  }
  return [];
}

export function networkViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  const isLibraryScope = file.startsWith(PRODUCT_LIB_PREFIX) && !TEST_PATTERN.test(file);
  const isAdapter = NETWORK_ADAPTER_DIRECTORIES.some((directory) => file.startsWith(`${directory}/`));
  if (!isLibraryScope || isAdapter) return [];
  return descendantsOf({ node: sourceOf({ file, text }) })
    .flatMap((node) => networkUseOf({ node }))
    .map((detail) => ({ file, rule: Rule.Network, detail }));
}

function urlOf({ text }: { text: string }): URL | null {
  if (!URL.canParse(text)) return null;
  return new URL(text);
}

function isWebUrl({ url }: { url: URL }): boolean {
  return Object.values<string>(UrlProtocol).includes(url.protocol);
}

function isLoopbackUrl({ url }: { url: URL }): boolean {
  return Object.values<string>(LoopbackHost).includes(url.hostname);
}

function unregisteredHostOf({ text }: { text: string }): string[] {
  const url = urlOf({ text });
  if (url === null) return [];
  if (!isWebUrl({ url }) || isLoopbackUrl({ url })) return [];
  return REGISTERED_PROCESSOR_HOSTS.includes(url.host) ? [] : [url.host];
}

function literalTextsOf({ file, text }: { file: string; text: string }): string[] {
  return descendantsOf({ node: sourceOf({ file, text }) }).flatMap((node) => {
    if (!ts.isStringLiteral(node) && !ts.isNoSubstitutionTemplateLiteral(node)) return [];
    return [node.text];
  });
}

function urlVariablesOf({ value }: { value: unknown }): string[] {
  if (Array.isArray(value)) return value.flatMap((item: unknown) => urlVariablesOf({ value: item }));
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, entry]: [string, unknown]) => {
    if (typeof entry === 'string' && key.endsWith(URL_VARIABLE_SUFFIX)) return [entry];
    return urlVariablesOf({ value: entry });
  });
}

function isWranglerConfig({ file }: { file: string }): boolean {
  return WRANGLER_CONFIG_PATTERN.test(basename(file));
}

export function hostViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (isWranglerConfig({ file })) {
    return urlVariablesOf({ value: parseToml(text) })
      .flatMap((value) => unregisteredHostOf({ text: value }))
      .map((detail) => ({ file, rule: Rule.Host, detail }));
  }
  const isHostScope = HOST_SCOPE_PREFIXES.some((prefix) => file.startsWith(prefix)) && !TEST_PATTERN.test(file);
  if (!isHostScope) return [];
  return literalTextsOf({ file, text })
    .flatMap((value) => unregisteredHostOf({ text: value }))
    .map((detail) => ({ file, rule: Rule.Host, detail }));
}

function moduleSpecifiersOf({ file, text }: { file: string; text: string }): string[] {
  return descendantsOf({ node: sourceOf({ file, text }) }).flatMap((node) => {
    if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) return [];
    if (node.moduleSpecifier === undefined || !ts.isStringLiteral(node.moduleSpecifier)) return [];
    return [node.moduleSpecifier.text];
  });
}

export function processorImportViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  const isProductionScope =
    !TEST_PATTERN.test(file) && [APP_PREFIX, PRODUCT_LIB_PREFIX, TOOL_PREFIX].some((prefix) => file.startsWith(prefix));
  const isAllowedFile = [...SYSTEM_DEFAULT_ROOTS, ...PROCESSOR_ADAPTER_FILES].includes(file);
  const isAdapter = PROCESSOR_ADAPTER_DIRECTORIES.some((directory) => file.startsWith(directory));
  if (!isProductionScope || isAllowedFile || isAdapter) return [];
  return moduleSpecifiersOf({ file, text })
    .filter((specifier) => specifier === PROCESSOR_MODULE)
    .map((detail) => ({ file, rule: Rule.Processor, detail }));
}

export const DEFAULT_PACKAGE_DIRS: Record<string, string> = {
  core: 'libs/core',
  client: 'libs/client',
  'jev-client': 'libs/jev-client',
  'media-preparer': 'libs/media-preparer',
  cli: 'tools/cli',
  server: 'apps/server',
};

function wranglerConfigsOf({ root }: { root: string }): string[] {
  const directory = join(root, 'apps');
  return readdirSync(directory, { recursive: true, encoding: 'utf8' })
    .filter((name) => isWranglerConfig({ file: name }) && !name.includes('node_modules'))
    .map((name) => `apps/${name}`);
}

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
  const violations = [...sourceFilesOf({ root }), ...wranglerConfigsOf({ root })].flatMap((file) => {
    const text = readFileSync(join(root, file), 'utf8');
    return [
      ...importViolationsOf({ file, text, packageDirs }),
      ...forbiddenApiViolationsOf({ file, text }),
      ...systemDefaultViolationsOf({ file, text }),
      ...sqlNowViolationsOf({ file, text }),
      ...networkViolationsOf({ file, text }),
      ...hostViolationsOf({ file, text }),
      ...processorImportViolationsOf({ file, text }),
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
