import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, normalize } from 'node:path';
import ts from 'typescript-ast';
import { parse as parseToml } from 'smol-toml';
import {
  ExternalProcessor,
  REGISTERED_ADAPTER_FILES,
  REGISTERED_PROCESSOR_HOSTS,
  SIGN_IN_REDIRECT_HOSTS,
} from '../../../libs/processors/src/external-processors';

export enum Rule {
  Import = 'import',
  ForbiddenApi = 'forbidden-api',
  SystemDefault = 'system-default',
  SqlNow = 'sql-now',
  Network = 'network',
  Host = 'host',
  Processor = 'processor',
  AdapterFile = 'adapter-file',
  Dependency = 'dependency',
  VendorName = 'vendor-name',
  PromptFile = 'prompt-file',
  RootContent = 'root-content',
}

enum UrlProtocol {
  Http = 'http:',
  Https = 'https:',
}

enum LoopbackHost {
  Localhost = 'localhost',
  Ipv4Loopback = '127.0.0.1',
}

export type Violation = { file: string; rule: Rule; detail: string };

type AllowEntry = { file: string; rule: Rule; detail: string; adr: string };

export type Report = { unallowed: Violation[]; staleEntries: AllowEntry[] };

const SOURCE_ROOTS = ['apps', 'libs', 'tools'];
const SOURCE_PATTERN = /\.ts$/;
const TEST_PATTERN = /\.test\.ts$|\/test\//;
const COMMENT_PATTERN = /^\s*(\/\/|\*|\/\*)/;
const IMPORT_PATTERN = /(?:import|export)\s[^'"`]*?from\s+['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)|import\s+['"]([^'"]+)['"]/g;
const ADAPTER_FILE_PATTERN = /(-adapters?|-client|-container|-blob-store|command-runner)\.ts$/;
const COMPOSITION_ROOTS = ['apps/server/src/index.ts', 'apps/server/src/config.ts', 'apps/server/e2e/worker.ts'];
const ADAPTER_IMPORT_ROOTS = [...COMPOSITION_ROOTS, 'tools/cli/src/main.ts'];
const FORBIDDEN_API_SCOPE = ['libs/', 'apps/', 'tools/cli/'];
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
const NETWORK_SCOPE_PREFIXES = ['libs/', 'apps/server/src/', 'apps/media-container/src/'];
const LOOPBACK_ADAPTER_DIRECTORIES = ['libs/free-port/'];
const DYNAMIC_HOST_DETAIL = 'dynamic host';
const URL_AUTHORITY_BOUNDARIES = ['/', '?', '#'];
const RUNTIME_PACKAGE_DIRECTORIES = ['apps/server', 'libs/core', 'libs/client', 'libs/media-preparer', 'apps/media-container'];
const RUNTIME_BUILTIN_PREFIXES = ['node:', 'cloudflare:'];
const WORKSPACE_PROTOCOL = 'workspace:';
const RUNTIME_DEPENDENCIES_PATH = 'tools/architecture/runtime-dependencies.json';
const PORT_SEPARATOR = ':';
const PATH_SEPARATOR = '/';
const HOST_SCOPE_PREFIXES = ['apps/server/src/', 'libs/'];
const WRANGLER_CONFIG_PATTERN = /^wrangler(\.[\w-]+)?\.toml$/;
const PROCESSOR_MODULE = '@akasha/jev-client';
const PROCESSOR_ADAPTER_DIRECTORIES = ['libs/jev-client/'];
const ADAPTER_FILE_SUFFIX_PATTERN = /-adapter\.ts$/;
const ADAPTER_FILE_PREFIXES = ['apps/', 'tools/', ...PROCESSOR_ADAPTER_DIRECTORIES];
const ADAPTER_PLACEMENT_DETAIL = 'placed outside apps, tools and the adapter package';
const ADAPTER_EXPORT_DETAIL = 'exports more than factory functions';
const ADAPTER_CORE_NAME_DETAIL = 'named like an adapter inside libs/core';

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
  return COMPOSITION_ROOTS.includes(file) || (ADAPTER_FILE_PATTERN.test(file) && !file.startsWith(`${CORE_DIRECTORY}/`));
}

function isForbiddenApiScope({ file }: { file: string }): boolean {
  return FORBIDDEN_API_SCOPE.some((prefix) => file.startsWith(prefix)) && !TEST_PATTERN.test(file) && !isCompositionOrAdapter({ file });
}

function isSystemDefaultScope({ file }: { file: string }): boolean {
  return !TEST_PATTERN.test(file) && !COMPOSITION_ROOTS.includes(file);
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
  const isNetworkScope = NETWORK_SCOPE_PREFIXES.some((prefix) => file.startsWith(prefix)) && !TEST_PATTERN.test(file);
  if (!isNetworkScope || REGISTERED_ADAPTER_FILES.includes(file)) return [];
  const isLibrary = file.startsWith(PRODUCT_LIB_PREFIX);
  const isLoopbackAdapter = LOOPBACK_ADAPTER_DIRECTORIES.some((directory) => file.startsWith(directory));
  return descendantsOf({ node: sourceOf({ file, text }) })
    .flatMap((node) => networkUseOf({ node }))
    .filter((use) => !(NETWORK_MODULES.includes(use) && (!isLibrary || isLoopbackAdapter)))
    .map((detail) => ({ file, rule: Rule.Network, detail }));
}

function isRegisteredHost({ host }: { host: string }): boolean {
  return REGISTERED_PROCESSOR_HOSTS.includes(host) || SIGN_IN_REDIRECT_HOSTS.includes(host);
}

function isLoopbackHost({ hostname }: { hostname: string }): boolean {
  return Object.values<string>(LoopbackHost).includes(hostname);
}

function unregisteredHostOfUrlText({ text }: { text: string }): string[] {
  if (!URL.canParse(text)) return [];
  const url = new URL(text);
  if (!Object.values<string>(UrlProtocol).includes(url.protocol) || isLoopbackHost({ hostname: url.hostname })) return [];
  return isRegisteredHost({ host: url.host }) ? [] : [url.host];
}

function unregisteredHostsOfPrefix({ prefix }: { prefix: string }): string[] {
  const scheme = Object.values<string>(UrlProtocol)
    .map((protocol) => `${protocol}//`)
    .find((candidate) => prefix.startsWith(candidate));
  if (scheme === undefined) return [];
  const authority = prefix.slice(scheme.length);
  const boundaries = URL_AUTHORITY_BOUNDARIES.map((boundary) => authority.indexOf(boundary)).filter((index) => index >= 0);
  if (boundaries.length === 0) return [DYNAMIC_HOST_DETAIL];
  const host = authority.slice(0, Math.min(...boundaries));
  if (host === '') return [DYNAMIC_HOST_DETAIL];
  if (isLoopbackHost({ hostname: beforeFirst({ text: host, separator: PORT_SEPARATOR }) })) return [];
  return isRegisteredHost({ host }) ? [] : [host];
}

function isConcatenation(node: ts.Node): node is ts.BinaryExpression {
  return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken;
}

function isLeftOfConcatenation({ node }: { node: ts.Node }): boolean {
  return isConcatenation(node.parent) && node.parent.left === node;
}

function leftmostOf({ node }: { node: ts.Expression }): ts.Expression {
  return isConcatenation(node) ? leftmostOf({ node: node.left }) : node;
}

function isStaticString(node: ts.Node): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral {
  return ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
}

function sourceHostsOf({ node }: { node: ts.Node }): string[] {
  if (ts.isTemplateExpression(node)) return unregisteredHostsOfPrefix({ prefix: node.head.text });
  if (isConcatenation(node) && !isLeftOfConcatenation({ node })) {
    const head = leftmostOf({ node });
    return isStaticString(head) ? unregisteredHostsOfPrefix({ prefix: head.text }) : [];
  }
  if (isStaticString(node) && !isLeftOfConcatenation({ node })) return unregisteredHostOfUrlText({ text: node.text });
  return [];
}

export function hostViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (isWranglerConfig({ file })) {
    const parsed = parseToml(text);
    const ownHosts = ownRouteHostsOf({ value: parsed });
    return allStringsOf({ value: parsed })
      .flatMap((value) => value.split(',').map((candidate) => candidate.trim()))
      .flatMap((candidate) => unregisteredHostOfUrlText({ text: candidate }))
      .filter((host) => !ownHosts.includes(host))
      .map((detail) => ({ file, rule: Rule.Host, detail }));
  }
  const isHostScope = HOST_SCOPE_PREFIXES.some((prefix) => file.startsWith(prefix)) && !TEST_PATTERN.test(file);
  if (!isHostScope) return [];
  return descendantsOf({ node: sourceOf({ file, text }) })
    .flatMap((node) => sourceHostsOf({ node }))
    .map((detail) => ({ file, rule: Rule.Host, detail }));
}

function allStringsOf({ value }: { value: unknown }): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap((item: unknown) => allStringsOf({ value: item }));
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap((item: unknown) => allStringsOf({ value: item }));
  return [];
}

function ownRouteHostsOf({ value }: { value: unknown }): string[] {
  if (Array.isArray(value)) return value.flatMap((item: unknown) => ownRouteHostsOf({ value: item }));
  if (value === null || typeof value !== 'object') return [];
  const pattern = 'pattern' in value && typeof value.pattern === 'string' ? value.pattern : null;
  const own = pattern === null ? [] : [beforeFirst({ text: pattern, separator: PATH_SEPARATOR })];
  return [...own, ...Object.values(value).flatMap((item: unknown) => ownRouteHostsOf({ value: item }))];
}

function isWranglerConfig({ file }: { file: string }): boolean {
  return WRANGLER_CONFIG_PATTERN.test(basename(file));
}

export function runtimeDependencyViolationsOf({ file, text, allowed }: { file: string; text: string; allowed: string[] }): Violation[] {
  const isRuntimeSource = RUNTIME_PACKAGE_DIRECTORIES.some((directory) => file.startsWith(`${directory}/src/`)) && !TEST_PATTERN.test(file);
  if (!isRuntimeSource) return [];
  return moduleSpecifiersOf({ file, text })
    .filter((specifier) => !specifier.startsWith('.') && !RUNTIME_BUILTIN_PREFIXES.some((prefix) => specifier.startsWith(prefix)))
    .map((specifier) => packageNameOf({ specifier }))
    .filter((name) => !isAllowedPackage({ name, allowed }))
    .map((detail) => ({ file, rule: Rule.Dependency, detail }));
}

export function manifestViolationsOf({ file, text, allowed }: { file: string; text: string; allowed: string[] }): Violation[] {
  if (!RUNTIME_PACKAGE_DIRECTORIES.some((directory) => file === `${directory}/package.json`)) return [];
  const manifest = JSON.parse(text) as { dependencies?: Record<string, string> };
  if (manifest.dependencies === undefined) return [];
  return Object.entries(manifest.dependencies)
    .filter(([name, version]) => !version.startsWith(WORKSPACE_PROTOCOL) && !isAllowedPackage({ name, allowed }))
    .map(([detail]) => ({ file, rule: Rule.Dependency, detail }));
}

function beforeFirst({ text, separator }: { text: string; separator: string }): string {
  const index = text.indexOf(separator);
  return index === -1 ? text : text.slice(0, index);
}

function packageNameOf({ specifier }: { specifier: string }): string {
  const segmentCount = specifier.startsWith('@') ? 2 : 1;
  return specifier.split('/').slice(0, segmentCount).join('/');
}

function isAllowedPackage({ name, allowed }: { name: string; allowed: string[] }): boolean {
  return name.startsWith(WORKSPACE_SCOPE) || allowed.includes(name);
}

function moduleSpecifiersOf({ file, text }: { file: string; text: string }): string[] {
  return descendantsOf({ node: sourceOf({ file, text }) }).flatMap((node) => {
    if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) return [];
    if (node.moduleSpecifier === undefined || !ts.isStringLiteral(node.moduleSpecifier)) return [];
    return [node.moduleSpecifier.text];
  });
}

const PROCESSOR_ADAPTER_SPECIFIER_PATTERN = /-adapter$/;

function isProcessorAdapterFile({ file }: { file: string }): boolean {
  return ADAPTER_FILE_SUFFIX_PATTERN.test(file) || PROCESSOR_ADAPTER_DIRECTORIES.some((directory) => file.startsWith(directory));
}

function isExportedValueStatement({ statement }: { statement: ts.Statement }): boolean {
  if (ts.isExportDeclaration(statement)) return true;
  const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined;
  if (modifiers === undefined) return false;
  const isExported = modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
  return isExported && (ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement) || ts.isVariableStatement(statement));
}

export function adapterFileViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (file.startsWith(`${CORE_DIRECTORY}/`)) {
    return ADAPTER_FILE_PATTERN.test(file) ? [{ file, rule: Rule.AdapterFile, detail: ADAPTER_CORE_NAME_DETAIL }] : [];
  }
  if (!ADAPTER_FILE_SUFFIX_PATTERN.test(file)) return [];
  const isPlacedInAllowedPackage = ADAPTER_FILE_PREFIXES.some((prefix) => file.startsWith(prefix));
  const placementViolations: Violation[] = isPlacedInAllowedPackage
    ? []
    : [{ file, rule: Rule.AdapterFile, detail: ADAPTER_PLACEMENT_DETAIL }];
  const exportViolations = sourceOf({ file, text })
    .statements.filter((statement) => isExportedValueStatement({ statement }))
    .map(() => ({ file, rule: Rule.AdapterFile, detail: ADAPTER_EXPORT_DETAIL }));
  return [...placementViolations, ...exportViolations];
}

export function processorImportViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  const isProductionScope =
    !TEST_PATTERN.test(file) && [APP_PREFIX, PRODUCT_LIB_PREFIX, TOOL_PREFIX].some((prefix) => file.startsWith(prefix));
  if (!isProductionScope) return [];
  const isRoot = ADAPTER_IMPORT_ROOTS.includes(file);
  return moduleSpecifiersOf({ file, text })
    .filter((specifier) => {
      if (isRoot) return false;
      if (specifier === PROCESSOR_MODULE) return !isProcessorAdapterFile({ file });
      return PROCESSOR_ADAPTER_SPECIFIER_PATTERN.test(specifier);
    })
    .map((detail) => ({ file, rule: Rule.Processor, detail }));
}

const DEFAULT_PACKAGE_DIRS: Record<string, string> = {
  core: 'libs/core',
  client: 'libs/client',
  'jev-client': 'libs/jev-client',
  processors: 'libs/processors',
  'media-preparer': 'libs/media-preparer',
  cli: 'tools/cli',
  server: 'apps/server',
};

function normalizedNameOf({ text }: { text: string }): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const VENDOR_TOKENS: string[] = [
  'cloudflare',
  'workers ai',
  'durable object',
  'claude',
  'grok',
  'openai',
  'anthropic',
  'gemini',
  'openrouter',
];

const VENDOR_NAMES: string[] = [...Object.values(ExternalProcessor), ...VENDOR_TOKENS].map((name) => normalizedNameOf({ text: name }));

const VENDOR_IDENTIFIER = 'container';

const VENDOR_HOSTS: string[] = REGISTERED_PROCESSOR_HOSTS.map((host) => host.toLowerCase());

function namesVendorOf({ text }: { text: string }): boolean {
  const normalized = normalizedNameOf({ text });
  return VENDOR_NAMES.some((name) => normalized.includes(name));
}

function hostsVendorOf({ text }: { text: string }): boolean {
  const lowered = text.toLowerCase();
  return VENDOR_HOSTS.some((host) => (host.includes('.') ? lowered.includes(host) : lowered === host));
}

function vendorTokenOf({ node }: { node: ts.Node }): string | null {
  if (ts.isIdentifier(node)) return namesVendorOf({ text: node.text }) || node.text === VENDOR_IDENTIFIER ? node.text : null;
  if (!ts.isStringLiteral(node) && !ts.isNoSubstitutionTemplateLiteral(node)) return null;
  return namesVendorOf({ text: node.text }) || hostsVendorOf({ text: node.text }) ? node.text : null;
}

export function vendorNameViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!file.startsWith(`${CORE_DIRECTORY}/src/`) || TEST_PATTERN.test(file)) return [];
  return descendantsOf({ node: sourceOf({ file, text }) })
    .flatMap((node) => {
      const token = vendorTokenOf({ node });
      return token === null ? [] : [token];
    })
    .map((detail) => ({ file, rule: Rule.VendorName, detail }));
}

const PROMPT_FILE_SUFFIX = '.prompt.ts';
const PROMPT_MODULE_SUFFIX = '.prompt';
const PROMPT_XML_TAG_PATTERN = /<(role|task|rules|examples|output)>/;
const PROMPT_IMPORT_MODULE_PATTERN = /^@akasha\/core$|(^|[\/-])(constants|contract|tool)$/;
const SYSTEM_MESSAGE_ROLE = 'system';
const PROMPT_JOIN_METHOD = 'join';
const REQUIRE_FUNCTION = 'require';
const ROLE_PROPERTY = 'role';
const CONTENT_PROPERTY = 'content';
const PROMPT_XML_DETAIL = 'prompt XML tag outside a prompt file';
const SYSTEM_CONTENT_DETAIL = 'system message content is not from a prompt file';
const PROMPT_IMPORT_DETAIL = 'prompt file imports outside constants, core and types';
const PROMPT_EXPORT_DETAIL = 'prompt file exports a value that is not text';

function isPromptImportModule({ specifier }: { specifier: string }): boolean {
  return PROMPT_IMPORT_MODULE_PATTERN.test(specifier) || specifier.endsWith(PROMPT_MODULE_SUFFIX);
}

function isExportedNode({ node }: { node: ts.Node }): boolean {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  if (modifiers === undefined) return false;
  return modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
}

function isJoinedTextOf({ node }: { node: ts.CallExpression }): boolean {
  const callee = node.expression;
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== PROMPT_JOIN_METHOD) return false;
  return ts.isArrayLiteralExpression(callee.expression) && isPromptTextValue({ node: callee.expression });
}

function isReferenceOf({ node }: { node: ts.Expression }): boolean {
  return ts.isIdentifier(node) || ts.isPropertyAccessExpression(node);
}

function isPromptTextValue({ node }: { node: ts.Expression }): boolean {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isIdentifier(node)) return true;
  if (ts.isTemplateExpression(node)) return node.templateSpans.every((span) => isReferenceOf({ node: span.expression }));
  if (ts.isCallExpression(node)) return isJoinedTextOf({ node });
  if (ts.isObjectLiteralExpression(node)) {
    return node.properties.every((property) => ts.isPropertyAssignment(property) && isPromptTextValue({ node: property.initializer }));
  }
  if (ts.isArrayLiteralExpression(node)) return node.elements.every((element) => isPromptTextValue({ node: element }));
  return ts.isArrowFunction(node) || ts.isFunctionExpression(node);
}

function isPromptExportValid({ statement }: { statement: ts.Statement }): boolean {
  if (ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) return !isExportedNode({ node: statement });
  if (!ts.isVariableStatement(statement) || !isExportedNode({ node: statement })) return true;
  return statement.declarationList.declarations.every(
    (declaration) => declaration.initializer !== undefined && isPromptTextValue({ node: declaration.initializer }),
  );
}

function bindsValueOf({ importClause }: { importClause: ts.ImportClause }): boolean {
  if (importClause.isTypeOnly) return false;
  if (importClause.name !== undefined) return true;
  const { namedBindings } = importClause;
  if (namedBindings === undefined) return false;
  if (ts.isNamespaceImport(namedBindings)) return true;
  return namedBindings.elements.some((element) => !element.isTypeOnly);
}

function isPromptImportValid({ declaration }: { declaration: ts.ImportDeclaration }): boolean {
  if (!ts.isStringLiteral(declaration.moduleSpecifier)) return true;
  const isValueImport = declaration.importClause === undefined || bindsValueOf({ importClause: declaration.importClause });
  return !isValueImport || isPromptImportModule({ specifier: declaration.moduleSpecifier.text });
}

function promptNamesOf({ source }: { source: ts.SourceFile }): Set<string> {
  return new Set(
    source.statements.filter(ts.isImportDeclaration).flatMap((declaration) => {
      if (!ts.isStringLiteral(declaration.moduleSpecifier)) return [];
      if (!declaration.moduleSpecifier.text.endsWith(PROMPT_MODULE_SUFFIX)) return [];
      const clause = declaration.importClause;
      if (clause === undefined) return [];
      const named = clause.namedBindings !== undefined && ts.isNamedImports(clause.namedBindings) ? clause.namedBindings.elements : [];
      return [...(clause.name === undefined ? [] : [clause.name.text]), ...named.map((element) => element.name.text)];
    }),
  );
}

function unwrappedOf({ node }: { node: ts.Expression }): ts.Expression {
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node))
    return unwrappedOf({ node: node.expression });
  return node;
}

function keyOf({ property }: { property: ts.PropertyAssignment | ts.ShorthandPropertyAssignment }): string | null {
  const { name } = property;
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) return name.text;
  return null;
}

function isSystemMessage({ node }: { node: ts.ObjectLiteralExpression }): boolean {
  return node.properties.some((property) => {
    if (!ts.isPropertyAssignment(property) || keyOf({ property }) !== ROLE_PROPERTY) return false;
    const role = unwrappedOf({ node: property.initializer });
    return ts.isStringLiteral(role) && role.text === SYSTEM_MESSAGE_ROLE;
  });
}

function contentOfMessage({ node }: { node: ts.ObjectLiteralExpression }): ts.Expression | null {
  const content = node.properties.find(
    (property): property is ts.PropertyAssignment | ts.ShorthandPropertyAssignment =>
      (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) && keyOf({ property }) === CONTENT_PROPERTY,
  );
  if (content === undefined) return null;
  if (ts.isShorthandPropertyAssignment(content)) return content.name;
  return unwrappedOf({ node: content.initializer });
}

function isPromptContent({ content, promptNames }: { content: ts.Expression; promptNames: Set<string> }): boolean {
  const callee = ts.isCallExpression(content) ? content.expression : content;
  return ts.isIdentifier(callee) && promptNames.has(callee.text);
}

function isDynamicLoad({ node }: { node: ts.Node }): boolean {
  if (!ts.isCallExpression(node)) return false;
  return (
    node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === REQUIRE_FUNCTION)
  );
}

function isPromptStatementValid({ statement }: { statement: ts.Statement }): boolean {
  if (ts.isExportDeclaration(statement)) {
    const specifier = statement.moduleSpecifier;
    return (
      specifier === undefined ||
      statement.isTypeOnly ||
      (ts.isStringLiteral(specifier) && isPromptImportModule({ specifier: specifier.text }))
    );
  }
  if (ts.isExpressionStatement(statement) || ts.isExportAssignment(statement) || ts.isImportEqualsDeclaration(statement)) return false;
  return isPromptExportValid({ statement });
}

export function promptFileViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  const source = sourceOf({ file, text });
  const nodes = descendantsOf({ node: source });
  const promptNames = promptNamesOf({ source });
  const xmlViolations = isPromptFile({ file })
    ? []
    : nodes
        .filter(
          (node) =>
            (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) &&
            PROMPT_XML_TAG_PATTERN.test(node.getText()),
        )
        .map(() => ({ file, rule: Rule.PromptFile, detail: PROMPT_XML_DETAIL }));
  const systemViolations = nodes
    .filter((node): node is ts.ObjectLiteralExpression => ts.isObjectLiteralExpression(node) && isSystemMessage({ node }))
    .filter((node) => {
      const content = contentOfMessage({ node });
      return content === null || !isPromptContent({ content, promptNames });
    })
    .map(() => ({ file, rule: Rule.PromptFile, detail: SYSTEM_CONTENT_DETAIL }));
  if (!isPromptFile({ file })) return [...xmlViolations, ...systemViolations];
  const importViolations = source.statements
    .filter(ts.isImportDeclaration)
    .filter((declaration) => !isPromptImportValid({ declaration }))
    .map(() => ({ file, rule: Rule.PromptFile, detail: PROMPT_IMPORT_DETAIL }));
  const statementViolations = source.statements
    .filter((statement) => !isPromptStatementValid({ statement }))
    .map(() => ({ file, rule: Rule.PromptFile, detail: PROMPT_EXPORT_DETAIL }));
  const loadViolations = nodes
    .filter((node) => isDynamicLoad({ node }))
    .map(() => ({ file, rule: Rule.PromptFile, detail: PROMPT_IMPORT_DETAIL }));
  return [...systemViolations, ...importViolations, ...statementViolations, ...loadViolations];
}

function isPromptFile({ file }: { file: string }): boolean {
  return file.endsWith(PROMPT_FILE_SUFFIX);
}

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

function runtimeAllowListOf({ root }: { root: string }): string[] {
  const { packages } = JSON.parse(readFileSync(join(root, RUNTIME_DEPENDENCIES_PATH), 'utf8')) as { packages: { name: string }[] };
  return packages.map(({ name }) => name);
}

function runtimeManifestsOf({ root }: { root: string }): string[] {
  return RUNTIME_PACKAGE_DIRECTORIES.map((directory) => `${directory}/package.json`).filter((file) => existsSync(join(root, file)));
}

const ROOT_CONTENT_DETAIL = 'exports domain logic from a composition root; roots hold only wiring';
const ROOT_WIRING_BASE_PATTERN = /BrainStore|DurableObject/;
const ENVIRONMENT_PARAMETER_PATTERN = /\benv\b/;

function isWiringClass({ declaration, sourceFile }: { declaration: ts.ClassDeclaration; sourceFile: ts.SourceFile }): boolean {
  const heritage = declaration.heritageClauses;
  if (heritage === undefined) return false;
  return heritage.some((clause) => ROOT_WIRING_BASE_PATTERN.test(clause.getText(sourceFile)));
}

function isWiringFunction({ declaration, sourceFile }: { declaration: ts.FunctionDeclaration; sourceFile: ts.SourceFile }): boolean {
  return declaration.parameters.some((parameter) => ENVIRONMENT_PARAMETER_PATTERN.test(parameter.getText(sourceFile)));
}

function isDomainExportStatement({ statement, sourceFile }: { statement: ts.Statement; sourceFile: ts.SourceFile }): boolean {
  if (ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement)) return false;
  const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined;
  if (modifiers === undefined) return false;
  const isExported = modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
  if (!isExported) return false;
  if (ts.isClassDeclaration(statement)) return !isWiringClass({ declaration: statement, sourceFile });
  if (ts.isFunctionDeclaration(statement)) return !isWiringFunction({ declaration: statement, sourceFile });
  return ts.isEnumDeclaration(statement) || ts.isVariableStatement(statement);
}

export function rootContentViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!COMPOSITION_ROOTS.includes(file)) return [];
  const sourceFile = sourceOf({ file, text });
  return sourceFile.statements
    .filter((statement) => isDomainExportStatement({ statement, sourceFile }))
    .map(() => ({ file, rule: Rule.RootContent, detail: ROOT_CONTENT_DETAIL }));
}

export function checkRepository({ root }: { root: string }): Report {
  const packageDirs = packageDirsOf({ root });
  const runtimeAllowed = runtimeAllowListOf({ root });
  const violations = [...sourceFilesOf({ root }), ...wranglerConfigsOf({ root }), ...runtimeManifestsOf({ root })].flatMap((file) => {
    const text = readFileSync(join(root, file), 'utf8');
    return [
      ...importViolationsOf({ file, text, packageDirs }),
      ...forbiddenApiViolationsOf({ file, text }),
      ...systemDefaultViolationsOf({ file, text }),
      ...sqlNowViolationsOf({ file, text }),
      ...networkViolationsOf({ file, text }),
      ...hostViolationsOf({ file, text }),
      ...processorImportViolationsOf({ file, text }),
      ...adapterFileViolationsOf({ file, text }),
      ...vendorNameViolationsOf({ file, text }),
      ...promptFileViolationsOf({ file, text }),
      ...rootContentViolationsOf({ file, text }),
      ...runtimeDependencyViolationsOf({ file, text, allowed: runtimeAllowed }),
      ...manifestViolationsOf({ file, text, allowed: runtimeAllowed }),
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
