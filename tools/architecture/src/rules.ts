import { basename, dirname, extname, join, normalize, posix } from 'node:path';
import ts from 'typescript-ast';
import { parse as parseToml } from 'smol-toml';
import {
  REGISTERED_ADAPTER_FILES,
  REGISTERED_PROCESSOR_BINDINGS,
  REGISTERED_PROCESSOR_HOSTS,
  REGISTERED_PROCESSOR_NAMES,
  SIGN_IN_REDIRECT_HOSTS,
} from '../../../libs/processors/src/external-processors';
import { DEFAULT_TIME_ZONE } from '../../../libs/core/src/locale';
import { FileEntryKind, SymlinkPolicy } from '../../../libs/core/src/file-system';
import type { FileSystem } from '../../../libs/core/src/file-system-port';
import type { Violation, Report, AllowEntry, RatchetEntry } from './types/rules.types';
import type {
  ManifestEntry,
  PackageEntryManifest,
  WranglerDeclarations,
  ModuleSpecifierDeclaration,
  ModuleUse,
  PromptScope,
} from './types/rules.types';
import type { BarrelOrigins } from './types/barrel-origins.types';

export enum Rule {
  Import = 'import',
  DeepImportAdaptersOnly = 'deep-import-adapters-only',
  ForbiddenApi = 'forbidden-api',
  SystemDefault = 'system-default',
  SqlNow = 'sql-now',
  Network = 'network',
  Host = 'host',
  Processor = 'processor',
  AdapterFolderImport = 'adapter-folder-import',
  AdapterBarrelImport = 'adapter-barrel-import',
  AdapterFile = 'adapter-file',
  InfraRole = 'infra-role',
  ToolingInfra = 'tooling-infra',
  CompositionNeutrality = 'composition-neutrality',
  CloudflareImport = 'cloudflare-import',
  AdapterPackageImport = 'adapter-package-import',
  AdapterImportDirection = 'adapter-import-direction',
  Dependency = 'dependency',
  VendorName = 'vendor-name',
  Cast = 'cast',
  Fallback = 'fallback',
  Patch = 'patch',
  GraphEdgeRead = 'graph-edge-read',
  HandoffAttachmentIsolation = 'handoff-attachment-isolation',
  McpSdkIsolation = 'mcp-sdk-isolation',
  VendorVocabulary = 'vendor-vocabulary',
  LocalToolVocabulary = 'local-tool-vocabulary',
  AdapterDependency = 'adapter-dependency',
  AdapterPackageBody = 'adapter-package-body',
  AdapterClassification = 'adapter-classification',
  AdapterContractImport = 'adapter-contract-import',
  AdapterCoreImport = 'adapter-core-import',
  Environment = 'environment',
  PortShadow = 'port-shadow',
  PromptFile = 'prompt-file',
  TypeFile = 'type-file',
  LocalTypeFile = 'local-type-file',
  HttpStatusConstant = 'http-status-constant',
  DuplicateTypeName = 'duplicate-type-name',
  AdapterPromptContent = 'adapter-prompt-content',
  RootContent = 'root-content',
  RootReexport = 'root-reexport',
  Locale = 'locale',
  StatementImport = 'statement-import',
  UserText = 'user-text',
  NoSqlInCore = 'no-sql-in-core',
  AdapterTransition = 'adapter-transition',
  AdapterPolicy = 'adapter-policy',
  DatabaseAccess = 'database-access',
  TestSupport = 'test-support',
  ProductionTestImport = 'production-test-import',
  ContractSuite = 'contract-suite',
}

enum PackageRole {
  Adapter = 'adapter',
}

enum UrlProtocol {
  Http = 'http:',
  Https = 'https:',
}

enum LocaleMethod {
  ToLocaleString = 'toLocaleString',
  ToLocaleDateString = 'toLocaleDateString',
  ToLocaleTimeString = 'toLocaleTimeString',
  LocaleCompare = 'localeCompare',
}

enum LoopbackHost {
  Localhost = 'localhost',
  Ipv4Loopback = '127.0.0.1',
}
export const RATCHET_STALE_MESSAGE =
  'a ratchet count is above the real count: run `npm run ratchet` in tools/architecture to regenerate it';

export enum RatchetOwner {
  Server = 'T',
  Tools = 'N',
  Libs = 'P',
  Core = 'R',
}

const RATCHET_PATH = 'tools/architecture/architecture-ratchet.json';
const SERVER_APP_PREFIX = 'apps/server/';
const SERVER_SUPPORT_PREFIXES = ['apps/server/scripts/', 'apps/server/e2e/'];
const CORE_PREFIX = 'libs/core/';
const TOOLS_PREFIXES = ['tools/', 'apps/media-container/'];
const LIBS_PREFIX = 'libs/';

export function ratchetOwnerOf({ file }: { file: string }): RatchetOwner {
  if (file.startsWith(CORE_PREFIX) || SERVER_SUPPORT_PREFIXES.some((prefix) => file.startsWith(prefix))) return RatchetOwner.Core;
  if (file.startsWith(SERVER_APP_PREFIX)) return RatchetOwner.Server;
  if (TOOLS_PREFIXES.some((prefix) => file.startsWith(prefix))) return RatchetOwner.Tools;
  if (file.startsWith(LIBS_PREFIX)) return RatchetOwner.Libs;
  return RatchetOwner.Core;
}

function ratchetKeyOf({ file, rule }: { file: string; rule: string }): string {
  return `${rule}|${file}`;
}

function countOf({ counts, key }: { counts: Map<string, number>; key: string }): number {
  const count = counts.get(key);
  if (count === undefined) return 0;
  return count;
}

const SOURCE_ROOTS = ['apps', 'libs', 'tools'];
const SOURCE_PATTERN = /\.ts$/;
const TEST_PATTERN = /\.test\.ts$|\/test\//;
const TEST_ROOT_PATTERN = /\.test\.ts$|\/test\/|^tools\/e2e\/|^apps\/[^/]+\/e2e\/|^tools\/cli\/docker\//;
const TEST_FILE_PATTERN = /\.test\.ts$|\/test\//;
const COMMENT_PATTERN = /^\s*(\/\/|\*|\/\*)/;
const ADAPTER_FILE_SUFFIXES = ['-adapter', '-adapters'];
const ADAPTER_FILE_PATTERN = new RegExp(`(?:${ADAPTER_FILE_SUFFIXES.join('|')})\\.ts$`);
const ADAPTER_NAMED_FILE_PATTERN = /-adapters?(\.[\w-]+)?(\.test)?\.ts$|^node-adapters(\.test)?\.ts$/;
const ADAPTERS_FOLDER_PATTERN = /\/adapters\/[^/]+$/;
const ADAPTERS_TYPES_FOLDER_PATTERN = /\/adapters\/types\/[^/]+$/;
const ADAPTERS_IN_PATH_PATTERN = /(^|\/)adapters\//;
const APP_SOURCE_PATTERN = /^apps\/[^/]+\/src\//;
const INFRA_API_NAMES: string[] = [
  'D1Database',
  'DurableObjectState',
  'DurableObjectStorage',
  'DurableObjectNamespace',
  'DurableObjectStub',
  'RateLimit',
  'Cloudflare',
  'SqlStorage',
  'R2Bucket',
  'R2ObjectBody',
  'KVNamespace',
  'Ai',
  'Fetcher',
  'Queue',
  'ExecutionContext',
  'RpcTarget',
  'Container',
  'D1Result',
  'D1PreparedStatement',
  'WorkerEntrypoint',
];
const INFRA_MODULE_PREFIXES: string[] = ['node:', 'agents/', '@simplewebauthn/'];
const CLOUDFLARE_MODULE_PREFIXES: string[] = ['@cloudflare/', 'cloudflare:'];
const CLOUDFLARE_IMPORT_DETAIL = 'Cloudflare outside an adapters folder';
const INFRA_ROLE_DETAIL = 'infrastructure outside an adapters folder';
const TOOLING_INFRA_MODULES: string[] = [
  'node:child_process',
  'node:fs',
  'node:fs/promises',
  'node:http',
  'node:https',
  'node:net',
  'miniflare',
  'wrangler',
];
const TOOLING_INFRA_SCOPE_PATTERN = /^(tools\/[^/]+|apps\/[^/]+\/(e2e|scripts|test|docker))\//;
const DURABLE_OBJECT_BRANCH_DETAIL = 'branching logic in a Durable Object class: map domain errors in an adapter, the class only wires';
const DURABLE_OBJECT_METHOD_DETAIL = 'Durable Object method has too many statements: the class only wires';
const MAX_DURABLE_OBJECT_METHOD_STATEMENTS = 5;
const LOGICAL_CONTROL_OPERATORS: ts.SyntaxKind[] = [
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
];
const ADAPTER_PACKAGE_DETAIL = 'business code imports an adapter package';
const ADAPTER_IMPORT_DETAIL = 'business code imports an adapters folder';
const SRC_ADAPTERS_IMPORT_PATTERN = /\/src\/adapters\//;
const SRC_ADAPTERS_FOLDER_PATTERN = /\/src\/adapters\/(?:[^/]+\/)*[^/]+$/;
const FORBIDDEN_API_SCOPE = ['libs/', 'apps/', 'tools/cli/', 'tools/benchmark/src/', 'tools/recall-eval/src/', 'tools/docs-check/src/'];
const SYSTEM_EXPORT_PATTERN = /^export (?:const|function) (system[A-Z]\w*)\b/gm;
const SYSTEM_PREFIX = 'system';
const CORE_TYPE_EXPORT_PATTERN = /^export (?:type|interface) (\w+)/gm;
const EXPORTED_TYPE_PATTERN = /^export (?:type|interface|class) (\w+)/gm;
const HOSTNAME_PATTERN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const PROCESSOR_REGISTRY_FILE = 'libs/processors/src/external-processors.ts';
const ENVIRONMENT_TYPE_NAMES = ['NodeJS.ProcessEnv', 'Cloudflare.Env', 'Env'];
const UNKNOWN_CAST_DETAIL = 'as unknown as';
const REGISTERED_TOOL_MEMBER = 'registerTool';
const GRAPH_EDGE_READ_METHODS = ['neighborEdges', 'edgesBetween', 'reachedPath', 'edgesByIds'];
const VISIBILITY_PROPERTY = 'visibility';
const GLOBAL_OBJECT_NAMES = ['window', 'globalThis', 'self'];
const FORBIDDEN_GLOBALS = ['fetch', 'setTimeout', 'setInterval', 'randomUUID', 'getRandomValues'];
const FORBIDDEN_MEMBERS: [string, string][] = [
  ['Date.now', 'Date.now'],
  ['Math.random', 'Math.random'],
  ['performance.now', 'performance.now'],
  ['crypto.randomUUID', 'randomUUID'],
  ['crypto.getRandomValues', 'getRandomValues'],
  ['crypto.subtle', 'crypto.subtle'],
  ['AbortSignal.timeout', 'AbortSignal.timeout'],
  ['process.env', 'process.env'],
];
const BARE_DATE_CONSTRUCTOR = 'Date';
const BARE_DATE_DETAIL = 'new Date()';
const ENVIRONMENT_OBJECT_NAME = 'env';
const PROCESS_OBJECT_NAME = 'process';
const ENV_BINDING_DETAIL = 'env binding';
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
const PACKAGE_MANIFEST_NAME = 'package.json';
const CORE_ADAPTER_ROLE_DETAIL = 'declares the adapter role in libs/core';
const ADAPTER_PLACEMENT_DETAIL = 'placed outside apps, tools and the adapter package';
const ADAPTER_FOLDER_DETAIL = 'named like an adapter outside an adapters folder';
const ADAPTER_EXPORT_DETAIL = 'exports more than constants';

const CONSTANT_INITIALIZER_KINDS: ts.SyntaxKind[] = [
  ts.SyntaxKind.StringLiteral,
  ts.SyntaxKind.NumericLiteral,
  ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.ArrayLiteralExpression,
  ts.SyntaxKind.ObjectLiteralExpression,
  ts.SyntaxKind.AsExpression,
  ts.SyntaxKind.PrefixUnaryExpression,
  ts.SyntaxKind.TrueKeyword,
  ts.SyntaxKind.FalseKeyword,
];

function isConstantInitializer({ initializer, constantNames }: { initializer: ts.Expression; constantNames: string[] }): boolean {
  if (CONSTANT_INITIALIZER_KINDS.includes(initializer.kind)) return true;
  if (!ts.isTemplateExpression(initializer)) return false;
  return initializer.templateSpans.every(({ expression }) => ts.isIdentifier(expression) && constantNames.includes(expression.text));
}

function isConstantStatement({ statement, constantNames }: { statement: ts.Statement; constantNames: string[] }): boolean {
  if (ts.isEnumDeclaration(statement)) return true;
  if (!ts.isVariableStatement(statement)) return false;
  return statement.declarationList.declarations.every(
    (declaration) =>
      declaration.initializer !== undefined && isConstantInitializer({ initializer: declaration.initializer, constantNames }),
  );
}

function localConstantNamesOf({ statements, constantNames }: { statements: readonly ts.Statement[]; constantNames: string[] }): string[] {
  return statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) =>
      statement.declarationList.declarations.flatMap((declaration) =>
        ts.isIdentifier(declaration.name) &&
        declaration.initializer !== undefined &&
        isConstantInitializer({ initializer: declaration.initializer, constantNames })
          ? [declaration.name.text]
          : [],
      ),
    );
}

const PORT_ENFORCED_ADAPTER_ROOTS = [
  'apps/server/src/adapters/',
  'apps/server/scripts/adapters/',
  'apps/server/e2e/adapters/',
  'apps/media-container/src/adapters/',
  'apps/media-container/e2e/adapters/',
  'tools/benchmark/src/adapters/',
  'tools/cli/src/adapters/',
  'tools/recall-eval/src/adapters/',
];
const ADAPTER_PORT_DETAIL = 'exports a function or class that is not a port of the domain';
const ADAPTER_CORE_NAME_DETAIL = 'named like an adapter inside libs/core';
const STORE_PACKAGE = '@akasha/store-sqlite';
const STORE_IMPORT_PATTERN = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*'@akasha\/store-sqlite';/g;
const STATEMENT_NAME_PATTERN = /Statements?$/;
const TYPE_KEYWORD_PATTERN = /^type\s+/;
const TYPE_STATEMENT_PATTERN = /^import\s+type\s/;

function packageDirOf({ file }: { file: string }): string {
  const [root, name] = file.split('/');
  return `${root}/${name}`;
}

function isInAdapterDirectory({ file, adapterDirectories }: { file: string; adapterDirectories: string[] }): boolean {
  return !file.startsWith(`${CORE_DIRECTORY}/`) && adapterDirectories.some((directory) => file.startsWith(`${directory}/`));
}

function isAdapterFile({ file, adapterDirectories }: { file: string; adapterDirectories: string[] }): boolean {
  return ADAPTERS_FOLDER_PATTERN.test(file) && !TEST_PATTERN.test(file) && isInAdapterDirectory({ file, adapterDirectories });
}

function isCompositionOrAdapter({
  file,
  adapterDirectories,
  compositionRoots,
}: {
  file: string;
  adapterDirectories: string[];
  compositionRoots: string[];
}): boolean {
  return compositionRoots.includes(file) || isAdapterFile({ file, adapterDirectories });
}

function isWorkspaceSource({ file }: { file: string }): boolean {
  return [APP_PREFIX, PRODUCT_LIB_PREFIX, TOOL_PREFIX].some((prefix) => file.startsWith(prefix));
}

function isProductionSource({ file }: { file: string }): boolean {
  return isWorkspaceSource({ file }) && !TEST_PATTERN.test(file);
}

function isAppOrLibSource({ file }: { file: string }): boolean {
  return [APP_PREFIX, PRODUCT_LIB_PREFIX].some((prefix) => file.startsWith(prefix)) && !TEST_PATTERN.test(file);
}

function isForbiddenApiScope({ file, adapterDirectories }: { file: string; adapterDirectories: string[] }): boolean {
  return (
    FORBIDDEN_API_SCOPE.some((prefix) => file.startsWith(prefix)) &&
    !TEST_PATTERN.test(file) &&
    !isAdapterFile({ file, adapterDirectories })
  );
}

function isSystemDefaultScope({
  file,
  adapterDirectories,
  compositionRoots,
}: {
  file: string;
  adapterDirectories: string[];
  compositionRoots: string[];
}): boolean {
  return isProductionSource({ file }) && !compositionRoots.includes(file) && !isAdapterFile({ file, adapterDirectories });
}

function isSqlNowScope({ file }: { file: string }): boolean {
  return (file.startsWith('libs/') || file.startsWith('apps/')) && !TEST_PATTERN.test(file);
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
  if (name === undefined) return null;
  const packageDir = packageDirs[name];
  if (packageDir === undefined) return null;
  return packageDir;
}

function isDeepWorkspaceImport({ specifier }: { specifier: string }): boolean {
  return specifier.startsWith(WORKSPACE_SCOPE) && specifier.slice(WORKSPACE_SCOPE.length).includes('/');
}

const ADAPTERS_SUBPATH = 'adapters';
const TEST_SUPPORT_SUBPATH = 'test-support';

function workspaceSubpathOf({ specifier }: { specifier: string }): string {
  const rest = specifier.slice(WORKSPACE_SCOPE.length);
  return rest.slice(rest.indexOf('/') + 1);
}

function isAllowedDeepImport({
  file,
  specifier,
  compositionRoots,
}: {
  file: string;
  specifier: string;
  compositionRoots: string[];
}): boolean {
  const subpath = workspaceSubpathOf({ specifier });
  if (subpath === TEST_SUPPORT_SUBPATH) return TEST_PATTERN.test(file);
  const isAdaptersSubpath = subpath === ADAPTERS_SUBPATH || subpath.startsWith(`${ADAPTERS_SUBPATH}/`);
  return isAdaptersSubpath && (ADAPTERS_IN_PATH_PATTERN.test(file) || compositionRoots.includes(file));
}

const SCRIPT_RUNNER_TARGET_PATTERN = /(?:tsx|esbuild|bun build)\s+(\S+\.ts)(?=\s|$)/g;
const WRANGLER_MAIN_PATTERN = /^main\s*=\s*"([^"]+)"/m;

function binTargetsOf({ bin }: { bin: string | Record<string, string> | undefined }): string[] {
  if (bin === undefined) return [];
  if (typeof bin === 'string') return [bin];
  return Object.values(bin);
}

function scriptTargetsOf({ scripts }: { scripts: Record<string, string> | undefined }): string[] {
  if (scripts === undefined) return [];
  return Object.values(scripts).flatMap((command) =>
    [...command.matchAll(SCRIPT_RUNNER_TARGET_PATTERN)].flatMap(([, target]) => (target === undefined ? [] : [target])),
  );
}

function packageEntriesOf({ file, text }: ManifestEntry): string[] {
  const manifest = JSON.parse(text) as { bin?: string | Record<string, string>; scripts?: Record<string, string> };
  const targets = [...binTargetsOf({ bin: manifest.bin }), ...scriptTargetsOf({ scripts: manifest.scripts })];
  return targets.filter((target) => target.endsWith('.ts')).map((target) => posix.normalize(posix.join(dirname(file), target)));
}

function exportTargetsOf({ exportsField }: { exportsField: PackageEntryManifest['exports'] }): string[] {
  if (exportsField === undefined) return [];
  if (typeof exportsField === 'string') return [exportsField];
  return Object.values(exportsField);
}

function packageEntryFilesOf({ file, text }: ManifestEntry): string[] {
  const manifest = JSON.parse(text) as PackageEntryManifest;
  const targets = [manifest.main, ...exportTargetsOf({ exportsField: manifest.exports })].filter(
    (target): target is string => target !== undefined && target.endsWith('.ts'),
  );
  return targets.map((target) => posix.normalize(posix.join(dirname(file), target)));
}

export function durableObjectClassNamesOf({ wranglerConfigs }: { wranglerConfigs: ManifestEntry[] }): string[] {
  return wranglerConfigs.flatMap(({ text }) => {
    const declarations = parseToml(text) as WranglerDeclarations;
    const bindings = declarations.durable_objects === undefined ? [] : declarations.durable_objects.bindings;
    const containers = declarations.containers === undefined ? [] : declarations.containers;
    return [...bindings, ...containers].map(({ class_name: className }) => className);
  });
}

function wranglerEntriesOf({ file, text }: ManifestEntry): string[] {
  const { main } = parseToml(text) as { main?: string };
  return main === undefined ? [] : [posix.normalize(posix.join(dirname(file), main))];
}

const BUNDLER_RUNNERS: string[] = ['esbuild', 'tsx'];

function arrayLiteralsIn({ node }: { node: ts.Node }): ts.ArrayLiteralExpression[] {
  const nested: ts.ArrayLiteralExpression[] = [];
  node.forEachChild((child) => {
    nested.push(...arrayLiteralsIn({ node: child }));
  });
  return ts.isArrayLiteralExpression(node) ? [node, ...nested] : nested;
}

function manifestDirectoryOf({ file, manifests }: { file: string; manifests: ManifestEntry[] }): string {
  const directories = manifests.map((manifest) => dirname(manifest.file)).filter((directory) => file.startsWith(`${directory}/`));
  return directories.reduce((longest, directory) => (directory.length > longest.length ? directory : longest), '');
}

function bundlerEntriesOf({ file, text, manifests }: ManifestEntry & { manifests: ManifestEntry[] }): string[] {
  const packageDir = manifestDirectoryOf({ file, manifests });
  return arrayLiteralsIn({ node: sourceOf({ file, text }) }).flatMap((array) => {
    const values = array.elements.filter(ts.isStringLiteral).map((element) => element.text);
    if (!values.some((value) => BUNDLER_RUNNERS.includes(value))) return [];
    return values.filter((value) => value.endsWith('.ts')).map((target) => posix.normalize(posix.join(packageDir, target)));
  });
}

const ESBUILD_ENTRY_POINTS_PROPERTY = 'entryPoints';
const PATH_JOIN_FUNCTION = 'join';

function entryPointFileOf({ element, file, packageDir }: { element: ts.Expression; file: string; packageDir: string }): string[] {
  if (ts.isStringLiteral(element)) return [posix.normalize(posix.join(packageDir, element.text))];
  if (!ts.isCallExpression(element) || !ts.isIdentifier(element.expression) || element.expression.text !== PATH_JOIN_FUNCTION) return [];
  const target = element.arguments.at(-1);
  if (target === undefined || !ts.isStringLiteral(target)) return [];
  return [posix.normalize(posix.join(dirname(file), target.text))];
}

function esbuildEntryPointsOf({ file, text, manifests }: ManifestEntry & { manifests: ManifestEntry[] }): string[] {
  const packageDir = manifestDirectoryOf({ file, manifests });
  return descendantsOf({ node: sourceOf({ file, text }) }).flatMap((node) => {
    if (!ts.isPropertyAssignment(node) || !ts.isIdentifier(node.name) || node.name.text !== ESBUILD_ENTRY_POINTS_PROPERTY) return [];
    if (!ts.isArrayLiteralExpression(node.initializer)) return [];
    return node.initializer.elements
      .flatMap((element) => entryPointFileOf({ element, file, packageDir }))
      .filter((target) => target.endsWith('.ts'));
  });
}

export function compositionRootsOf({
  manifests,
  wranglerConfigs,
  sourceFiles,
}: {
  manifests: ManifestEntry[];
  wranglerConfigs: ManifestEntry[];
  sourceFiles: ManifestEntry[];
}): string[] {
  const roots = [
    ...manifests.flatMap(packageEntriesOf),
    ...wranglerConfigs.flatMap(wranglerEntriesOf),
    ...sourceFiles.flatMap((source) => bundlerEntriesOf({ ...source, manifests })),
    ...sourceFiles.flatMap((source) => esbuildEntryPointsOf({ ...source, manifests })),
    ...sourceFiles.flatMap((source) => vitestEntriesOf(source)),
  ];
  return [...new Set(roots)].sort();
}

const VITEST_CONFIG_PATTERN = /^vitest(\.[\w-]+)?\.config\.ts$/;
const VITEST_ENTRY_PROPERTIES: string[] = ['setupFiles', 'globalSetup'];

function isVitestConfig({ file }: { file: string }): boolean {
  return VITEST_CONFIG_PATTERN.test(basename(file));
}

function vitestEntriesOf({ file, text }: ManifestEntry): string[] {
  if (!isVitestConfig({ file })) return [];
  const configDirectory = dirname(file);
  return descendantsOf({ node: sourceOf({ file, text }) }).flatMap((node) => {
    if (!ts.isPropertyAssignment(node) || !ts.isIdentifier(node.name) || !VITEST_ENTRY_PROPERTIES.includes(node.name.text)) return [];
    const elements: ts.Expression[] = ts.isArrayLiteralExpression(node.initializer) ? [...node.initializer.elements] : [node.initializer];
    return elements.flatMap((element) => entryPointFileOf({ element, file, packageDir: configDirectory }));
  });
}

const TYPES_SUBPATH = 'types';

export function typesSpecifiersOf({ manifests }: { manifests: ManifestEntry[] }): string[] {
  return manifests.flatMap(({ file, text }) => {
    const { name, exports: exportsField } = JSON.parse(text) as { name: string; exports?: Record<string, string> };
    if (exportsField === undefined) return [];
    const target = exportsField[`./${TYPES_SUBPATH}`];
    if (target === undefined) return [];
    const targetFile = posix.normalize(posix.join(dirname(file), target));
    if (!TYPES_FOLDER_PATTERN.test(targetFile) || !targetFile.endsWith(TYPES_FILE_SUFFIX)) return [];
    return [`${name}/${TYPES_SUBPATH}`];
  });
}

function isTypeOnlyTypesImport({
  file,
  text,
  specifier,
  typesSpecifiers,
}: {
  file: string;
  text: string;
  specifier: string;
  typesSpecifiers: string[];
}): boolean {
  return typesSpecifiers.includes(specifier) && !valueModuleSpecifiersOf({ file, text }).includes(specifier);
}

export function deepImportViolationsOf({
  file,
  text,
  compositionRoots,
  typesSpecifiers = [],
}: {
  file: string;
  text: string;
  compositionRoots: string[];
  typesSpecifiers?: string[];
}): Violation[] {
  return moduleSpecifiersOf({ file, text })
    .filter(
      (specifier) =>
        isDeepWorkspaceImport({ specifier }) &&
        !isAllowedDeepImport({ file, specifier, compositionRoots }) &&
        !isTypeOnlyTypesImport({ file, text, specifier, typesSpecifiers }),
    )
    .map((specifier) => ({ file, rule: Rule.DeepImportAdaptersOnly, detail: specifier }));
}

function importBreaksRule({ source, target, isAdapterSupport }: { source: string; target: string; isAdapterSupport: boolean }): boolean {
  if (source === target) return false;
  if (isAdapterSupport && source.startsWith(PRODUCT_LIB_PREFIX)) return false;
  if (source === CORE_DIRECTORY) return true;
  if (source.startsWith(PRODUCT_LIB_PREFIX)) return target !== CORE_DIRECTORY;
  if (source.startsWith(APP_PREFIX)) return !target.startsWith(PRODUCT_LIB_PREFIX);
  if (source.startsWith(TOOL_PREFIX)) return !target.startsWith(PRODUCT_LIB_PREFIX);
  return true;
}

export function importViolationsOf({
  file,
  text,
  packageDirs = DEFAULT_PACKAGE_DIRS,
  adapterDirectories = [],
}: {
  file: string;
  text: string;
  packageDirs?: Record<string, string>;
  adapterDirectories?: string[];
}): Violation[] {
  const source = packageDirOf({ file });
  return moduleSpecifiersOf({ file, text }).flatMap((specifier) => {
    if (RUNTIME_NEUTRAL_DIRECTORIES.includes(source) && RUNTIME_FORBIDDEN_MODULE_PREFIXES.some((prefix) => specifier.startsWith(prefix))) {
      return [{ file, rule: Rule.Import, detail: specifier }];
    }
    const target = targetOf({ file, specifier, packageDirs });
    if (target === null) return [];
    const isAdapterSupport = ADAPTERS_IN_PATH_PATTERN.test(file) && adapterDirectories.includes(target);
    if (!importBreaksRule({ source, target, isAdapterSupport })) return [];
    return [{ file, rule: Rule.Import, detail: specifier }];
  });
}

export function statementImportViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!file.startsWith(APP_PREFIX)) return [];
  return [...text.matchAll(STORE_IMPORT_PATTERN)].flatMap((match) => {
    const body = match[1];
    if (body === undefined) throw new Error('STORE_IMPORT_PATTERN must capture the import list');
    const isTypeStatement = TYPE_STATEMENT_PATTERN.test(match[0]);
    return body
      .split(',')
      .map((part) => ({
        name: part.trim().replace(TYPE_KEYWORD_PATTERN, ''),
        isTypeName: isTypeStatement || TYPE_KEYWORD_PATTERN.test(part.trim()),
      }))
      .filter(({ name, isTypeName }) => STATEMENT_NAME_PATTERN.test(name) && !(isTypeName && ADAPTERS_FOLDER_PATTERN.test(file)))
      .map(({ name }) => ({ file, rule: Rule.StatementImport, detail: `${STORE_PACKAGE} ${name}` }));
  });
}

function isInfraRoleScope({ file, compositionRoots }: { file: string; compositionRoots: string[] }): boolean {
  return isInfraScope({ file }) && !compositionRoots.includes(file);
}

function isInfraScope({ file }: { file: string }): boolean {
  return APP_SOURCE_PATTERN.test(file) && isProductionSource({ file }) && !SRC_ADAPTERS_FOLDER_PATTERN.test(file);
}

function declaredNameOf({ statement }: { statement: ts.Statement }): string | null {
  if (ts.isExportAssignment(statement)) return 'default';
  if (ts.isVariableStatement(statement)) {
    const [declaration] = statement.declarationList.declarations;
    if (declaration === undefined || !ts.isIdentifier(declaration.name)) return null;
    return declaration.name.text;
  }
  if (!ts.isFunctionDeclaration(statement) && !ts.isClassDeclaration(statement) && !ts.isTypeAliasDeclaration(statement)) return null;
  if (statement.name === undefined) return null;
  return statement.name.text;
}

function infraUsesOf({ node }: { node: ts.Node }): string[] {
  if (ts.isIdentifier(node)) return INFRA_API_NAMES.includes(node.text) ? [node.text] : [];
  if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) return [];
  const specifier = node.moduleSpecifier.text;
  return INFRA_MODULE_PREFIXES.some((prefix) => specifier.startsWith(prefix)) ? [specifier] : [];
}

function isDeclaredDurableObject({
  declaration,
  durableObjectClassNames,
}: {
  declaration: ts.ClassDeclaration;
  durableObjectClassNames: string[];
}): boolean {
  return declaration.name !== undefined && durableObjectClassNames.includes(declaration.name.text);
}

function isToolingInfraScope({ file }: { file: string }): boolean {
  return TOOLING_INFRA_SCOPE_PATTERN.test(file) && isWorkspaceSource({ file }) && !ADAPTERS_IN_PATH_PATTERN.test(file);
}

export function toolingInfraViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!isToolingInfraScope({ file })) return [];
  return sourceOf({ file, text })
    .statements.filter(
      (statement): statement is ts.ImportDeclaration => ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly !== true,
    )
    .flatMap((statement) => (ts.isStringLiteral(statement.moduleSpecifier) ? [statement.moduleSpecifier.text] : []))
    .filter((specifier) => TOOLING_INFRA_MODULES.includes(specifier))
    .map((specifier) => ({ file, rule: Rule.ToolingInfra, detail: `${specifier}: ${INFRA_ROLE_DETAIL}` }));
}

export function infraRoleViolationsOf({
  file,
  text,
  compositionRoots,
  durableObjectClassNames,
}: {
  file: string;
  text: string;
  compositionRoots: string[];
  durableObjectClassNames: string[];
}): Violation[] {
  if (!isInfraScope({ file })) return [];
  const isCompositionRoot = compositionRoots.includes(file);
  const details = sourceOf({ file, text })
    .statements.filter(
      (statement) =>
        !isCompositionRoot ||
        (ts.isClassDeclaration(statement) && !isDeclaredDurableObject({ declaration: statement, durableObjectClassNames })),
    )
    .flatMap((statement) => [statement, ...descendantsOf({ node: statement })])
    .flatMap((node) => infraUsesOf({ node }));
  return [...new Set(details)].map((detail) => ({ file, rule: Rule.InfraRole, detail: `${detail}: ${INFRA_ROLE_DETAIL}` }));
}

function isBranchNode(node: ts.Node): boolean {
  return (
    ts.isIfStatement(node) ||
    ts.isSwitchStatement(node) ||
    ts.isCatchClause(node) ||
    ts.isTryStatement(node) ||
    ts.isConditionalExpression(node) ||
    (ts.isBinaryExpression(node) && LOGICAL_CONTROL_OPERATORS.includes(node.operatorToken.kind))
  );
}

function containsBranch({ node }: { node: ts.Node }): boolean {
  return isBranchNode(node) || ts.forEachChild(node, (child) => (containsBranch({ node: child }) ? true : undefined)) === true;
}

export function durableObjectNeutralityViolationsOf({
  file,
  text,
  compositionRoots,
  durableObjectClassNames,
}: {
  file: string;
  text: string;
  compositionRoots: string[];
  durableObjectClassNames: string[];
}): Violation[] {
  if (!compositionRoots.includes(file)) return [];
  return sourceOf({ file, text })
    .statements.filter(
      (statement): statement is ts.ClassDeclaration =>
        ts.isClassDeclaration(statement) && isDeclaredDurableObject({ declaration: statement, durableObjectClassNames }),
    )
    .flatMap((declaration) => {
      const branchViolations = containsBranch({ node: declaration })
        ? [{ file, rule: Rule.CompositionNeutrality, detail: DURABLE_OBJECT_BRANCH_DETAIL }]
        : [];
      const longMemberViolations = declaration.members
        .filter(
          (member): member is ts.MethodDeclaration | ts.ConstructorDeclaration =>
            (ts.isMethodDeclaration(member) || ts.isConstructorDeclaration(member)) &&
            member.body !== undefined &&
            member.body.statements.length > MAX_DURABLE_OBJECT_METHOD_STATEMENTS,
        )
        .map(() => ({ file, rule: Rule.CompositionNeutrality, detail: DURABLE_OBJECT_METHOD_DETAIL }));
      return [...branchViolations, ...longMemberViolations];
    });
}

export function cloudflareImportViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!isInfraScope({ file })) return [];
  return moduleSpecifiersOf({ file, text })
    .filter((specifier) => CLOUDFLARE_MODULE_PREFIXES.some((prefix) => specifier.startsWith(prefix)))
    .map((specifier) => ({ file, rule: Rule.CloudflareImport, detail: `${specifier}: ${CLOUDFLARE_IMPORT_DETAIL}` }));
}

export function adapterImportDirectionViolationsOf({
  file,
  text,
  compositionRoots,
}: {
  file: string;
  text: string;
  compositionRoots: string[];
}): Violation[] {
  if (!isInfraRoleScope({ file, compositionRoots })) return [];
  return moduleSpecifiersOf({ file, text })
    .filter((specifier) => specifier.startsWith('.') && SRC_ADAPTERS_IMPORT_PATTERN.test(normalize(join(dirname(file), specifier))))
    .map((specifier) => ({ file, rule: Rule.AdapterImportDirection, detail: `${specifier}: ${ADAPTER_IMPORT_DETAIL}` }));
}

export function adapterPackageImportViolationsOf({
  file,
  text,
  packageDirs = DEFAULT_PACKAGE_DIRS,
  adapterDirectories = [],
  compositionRoots,
}: {
  file: string;
  text: string;
  packageDirs?: Record<string, string>;
  adapterDirectories?: string[];
  compositionRoots: string[];
}): Violation[] {
  if (!isInfraRoleScope({ file, compositionRoots })) return [];
  return moduleSpecifiersOf({ file, text })
    .filter((specifier) => {
      if (specifier.startsWith('.')) return false;
      const target = targetOf({ file, specifier, packageDirs });
      return target !== null && adapterDirectories.includes(target);
    })
    .map((specifier) => ({ file, rule: Rule.AdapterPackageImport, detail: `${specifier}: ${ADAPTER_PACKAGE_DETAIL}` }));
}

export function forbiddenApiViolationsOf({
  file,
  text,
  adapterDirectories = [],
  compositionRoots,
}: {
  file: string;
  text: string;
  adapterDirectories?: string[];
  compositionRoots: string[];
}): Violation[] {
  if (!isForbiddenApiScope({ file, adapterDirectories })) return [];
  const details = descendantsOf({ node: sourceOf({ file, text }) }).flatMap((node) => forbiddenUsesOf({ node }));
  const rawDetails = compositionRoots.includes(file) ? details.filter((detail) => detail !== ENV_BINDING_DETAIL) : details;
  return [...new Set(rawDetails)].map((detail) => ({ file, rule: Rule.ForbiddenApi, detail }));
}

function forbiddenUsesOf({ node }: { node: ts.Node }): string[] {
  if (ts.isNewExpression(node)) return isBareDateConstructor({ node }) ? [BARE_DATE_DETAIL] : [];
  if (ts.isPropertyAccessExpression(node)) return forbiddenMemberUsesOf({ access: node });
  if (ts.isIdentifier(node)) return FORBIDDEN_GLOBALS.includes(node.text) && isValueReferenceOf({ identifier: node }) ? [node.text] : [];
  return [];
}

function isBareDateConstructor({ node }: { node: ts.NewExpression }): boolean {
  return (
    ts.isIdentifier(node.expression) &&
    node.expression.text === BARE_DATE_CONSTRUCTOR &&
    (node.arguments === undefined || node.arguments.length === 0)
  );
}

function isEnvironmentObject({ expression }: { expression: ts.Expression }): boolean {
  if (ts.isIdentifier(expression)) return expression.text === ENVIRONMENT_OBJECT_NAME;
  if (!ts.isPropertyAccessExpression(expression) || expression.name.text !== ENVIRONMENT_OBJECT_NAME) return false;
  return !(ts.isIdentifier(expression.expression) && expression.expression.text === PROCESS_OBJECT_NAME);
}

function forbiddenMemberUsesOf({ access }: { access: ts.PropertyAccessExpression }): string[] {
  if (isEnvironmentObject({ expression: access.expression })) return [ENV_BINDING_DETAIL];
  if (!ts.isIdentifier(access.expression)) return [];
  const objectName = access.expression.text;
  const memberName = access.name.text;
  if (GLOBAL_OBJECT_NAMES.includes(objectName) && FORBIDDEN_GLOBALS.includes(memberName)) return [memberName];
  return FORBIDDEN_MEMBERS.filter(([member]) => member === `${objectName}.${memberName}`).map(([, detail]) => detail);
}

export function systemDefaultViolationsOf({
  file,
  text,
  systemNames,
  adapterDirectories = [],
  compositionRoots,
}: {
  file: string;
  text: string;
  systemNames: string[];
  adapterDirectories?: string[];
  compositionRoots: string[];
}): Violation[] {
  if (!isSystemDefaultScope({ file, adapterDirectories, compositionRoots })) return [];
  return descendantsOf({ node: sourceOf({ file, text }) })
    .flatMap((node) =>
      ts.isIdentifier(node) && systemNames.includes(node.text) && isValueReferenceOf({ identifier: node }) ? [node.text] : [],
    )
    .map((detail) => ({ file, rule: Rule.SystemDefault, detail }));
}

export function sqlNowViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!isSqlNowScope({ file })) return [];
  const codeText = text
    .split('\n')
    .filter((line) => !COMMENT_PATTERN.test(line))
    .join('\n');
  return codeText.includes(SQL_NOW_LITERAL) ? [{ file, rule: Rule.SqlNow, detail: SQL_NOW_LITERAL }] : [];
}

const SQL_UPPERCASE_PATTERN = /\b(SELECT|INSERT|UPDATE|DELETE FROM|CREATE (TABLE|VIRTUAL|INDEX)|ALTER TABLE|WITH RECURSIVE|PRAGMA)\b/;
const SQL_SHAPE_PATTERN =
  /^\s*(select\s[\s\S]+\sfrom\s|insert\s+into\s|update\s+\w+\s+set\s|delete\s+from\s|pragma\s+\w|with\s+\w+\s+as\s*\()|\bfrom\s+\w+\s+where\b/i;
const SQL_DRIVER_TYPE_NAMES: string[] = ['SqlDatabase', 'SqlStatement', 'SqlParameter'];
const SQL_PREPARE_NAME = 'prepare';
const SQL_FRAGMENT_PATTERN = /\b(replace|lower|upper|trim|coalesce|substr|instr)\($/;

function sqlFragmentDetailsOf({ value }: { value: string }): string[] {
  const fragmentMatch = SQL_FRAGMENT_PATTERN.exec(value);
  return fragmentMatch === null ? [] : [fragmentMatch[0]];
}

function isNoSqlInCoreScope({ file }: { file: string }): boolean {
  return file.startsWith('libs/core/src/') && !TEST_PATTERN.test(file);
}

function isTextLiteral(
  node: ts.Node,
): node is ts.StringLiteral | ts.NoSubstitutionTemplateLiteral | ts.TemplateHead | ts.TemplateMiddle | ts.TemplateTail {
  return (
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node) ||
    ts.isTemplateHead(node) ||
    ts.isTemplateMiddle(node) ||
    ts.isTemplateTail(node)
  );
}

function sqlTextDetailsOf({ value }: { value: string }): string[] {
  const keywordMatch = SQL_UPPERCASE_PATTERN.exec(value);
  if (keywordMatch !== null) return [keywordMatch[0]];
  const shapeMatch = SQL_SHAPE_PATTERN.exec(value);
  if (shapeMatch !== null) return [shapeMatch[0].trim()];
  return sqlFragmentDetailsOf({ value });
}

function sqlImportDetailsOf({ node }: { node: ts.ImportDeclaration }): string[] {
  const specifier = ts.isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier.text : '';
  if (specifier === STORE_PACKAGE) return [STORE_PACKAGE];
  const bindings = node.importClause?.namedBindings;
  if (bindings === undefined || !ts.isNamedImports(bindings)) return [];
  return bindings.elements.map((element) => element.name.text).filter((name) => SQL_DRIVER_TYPE_NAMES.includes(name));
}

function sqlCallDetailsOf({ node }: { node: ts.CallExpression }): string[] {
  if (!ts.isPropertyAccessExpression(node.expression)) return [];
  return node.expression.name.text === SQL_PREPARE_NAME ? [SQL_PREPARE_NAME] : [];
}

function sqlNodeDetailsOf({ node }: { node: ts.Node }): string[] {
  if (ts.isImportDeclaration(node)) return sqlImportDetailsOf({ node });
  if (ts.isCallExpression(node)) return sqlCallDetailsOf({ node });
  if (isTextLiteral(node)) return sqlTextDetailsOf({ value: node.text });
  return [];
}

export function noSqlInCoreViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!isNoSqlInCoreScope({ file })) return [];
  const details: string[] = [];
  const visit = (node: ts.Node): void => {
    details.push(...sqlNodeDetailsOf({ node }));
    ts.forEachChild(node, visit);
  };
  visit(sourceOf({ file, text }));
  return details.map((detail) => ({ file, rule: Rule.NoSqlInCore, detail }));
}

const DATABASE_TYPE_NAMES: string[] = [
  ...SQL_DRIVER_TYPE_NAMES,
  'D1Database',
  'D1PreparedStatement',
  'SqlStorage',
  'DurableObjectStorage',
  'KVNamespace',
  'R2Bucket',
];
const DATABASE_STORAGE_PARENT_NAME = 'storage';
const DATABASE_STORAGE_SQL_NAME = 'sql';
const DATABASE_STORAGE_DETAIL = '.storage.sql';
const DATABASE_STATEMENT_PATTERN =
  /^\s*(SELECT\s|INSERT\s+INTO\s|UPDATE\s+\S+\s+SET\s|DELETE\s+FROM\s|CREATE\s|ALTER\s|WITH\s)|\bIN\s*\(\s*SELECT\s/;
const ADAPTER_SUBFOLDER_PATTERN = /(^|\/)adapters\//;

function isInLibsAdapterPackage({ file, adapterDirectories }: { file: string; adapterDirectories: string[] }): boolean {
  return adapterDirectories.some((directory) => directory.startsWith(LIBS_PREFIX) && file.startsWith(`${directory}/`));
}

function isDatabaseAccessExempt({ file, adapterDirectories }: { file: string; adapterDirectories: string[] }): boolean {
  if (file.startsWith(ARCHITECTURE_DIRECTORY_PREFIX)) return true;
  if (ADAPTER_SUBFOLDER_PATTERN.test(file)) return true;
  return isInLibsAdapterPackage({ file, adapterDirectories });
}

function isInTypePosition({ node }: { node: ts.Node }): boolean {
  return ts.findAncestor(node, ts.isTypeNode) !== undefined;
}

function databaseStatementDetailsOf({ value }: { value: string }): string[] {
  const match = DATABASE_STATEMENT_PATTERN.exec(value);
  if (match !== null) return [match[0].trim()];
  return sqlFragmentDetailsOf({ value });
}

function databaseAccessDetailsOf({ node, isCompositionRoot }: { node: ts.Node; isCompositionRoot: boolean }): string[] {
  if (ts.isIdentifier(node)) {
    const namesDatabase = DATABASE_TYPE_NAMES.includes(node.text);
    return namesDatabase && !(isCompositionRoot && isInTypePosition({ node })) ? [node.text] : [];
  }
  if (ts.isPropertyAccessExpression(node)) {
    const isStorageSql =
      node.name.text === DATABASE_STORAGE_SQL_NAME &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === DATABASE_STORAGE_PARENT_NAME;
    return isStorageSql ? [DATABASE_STORAGE_DETAIL] : [];
  }
  if (isTextLiteral(node)) return databaseStatementDetailsOf({ value: node.text });
  return [];
}

export function databaseAccessViolationsOf({
  file,
  text,
  adapterDirectories,
  compositionRoots,
}: {
  file: string;
  text: string;
  adapterDirectories: string[];
  compositionRoots: string[];
}): Violation[] {
  if (isDatabaseAccessExempt({ file, adapterDirectories })) return [];
  const isCompositionRoot = compositionRoots.includes(file);
  const details: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) return;
    details.push(...databaseAccessDetailsOf({ node, isCompositionRoot }));
    ts.forEachChild(node, visit);
  };
  visit(sourceOf({ file, text }));
  return details.map((detail) => ({ file, rule: Rule.DatabaseAccess, detail }));
}

function sourceOf({ file, text }: { file: string; text: string }): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

function descendantsOf({ node }: { node: ts.Node }): ts.Node[] {
  const found: ts.Node[] = [];
  const visit = ({ current }: { current: ts.Node }): void => {
    ts.forEachChild(current, (child) => {
      found.push(child);
      visit({ current: child });
    });
  };
  visit({ current: node });
  return found;
}

function isValueReferenceOf({ identifier }: { identifier: ts.Identifier }): boolean {
  const parent = identifier.parent;
  if (ts.isTypeQueryNode(parent)) return false;
  if ((ts.isVariableDeclaration(parent) || ts.isFunctionDeclaration(parent)) && parent.name === identifier) return false;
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

export function networkViolationsOf({
  file,
  text,
  adapterDirectories = [],
}: {
  file: string;
  text: string;
  adapterDirectories?: string[];
}): Violation[] {
  const isNetworkScope = NETWORK_SCOPE_PREFIXES.some((prefix) => file.startsWith(prefix)) && !TEST_PATTERN.test(file);
  if (!isNetworkScope || REGISTERED_ADAPTER_FILES.includes(file)) return [];
  const isLibrary = file.startsWith(PRODUCT_LIB_PREFIX);
  const isNetworkAdapter = SRC_ADAPTERS_FOLDER_PATTERN.test(file) && isInAdapterDirectory({ file, adapterDirectories });
  return descendantsOf({ node: sourceOf({ file, text }) })
    .flatMap((node) => networkUseOf({ node }))
    .filter((use) => !(NETWORK_MODULES.includes(use) && (!isLibrary || isNetworkAdapter)))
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
  const isHostScope =
    HOST_SCOPE_PREFIXES.some((prefix) => file.startsWith(prefix)) && !TEST_PATTERN.test(file) && !ADAPTERS_IN_PATH_PATTERN.test(file);
  if (!isHostScope) return [];
  return descendantsOf({ node: sourceOf({ file, text }) })
    .flatMap((node) => sourceHostsOf({ node }))
    .map((detail) => ({ file, rule: Rule.Host, detail }));
}

const VENDOR_HOST_LIST_FILES = ['libs/processors/src/external-processors.ts'];
const VENDOR_HOST_DETAIL = 'registered vendor host outside an adapter';

export function vendorHostViolationsOf({
  file,
  text,
  adapterDirectories,
}: {
  file: string;
  text: string;
  adapterDirectories: string[];
}): Violation[] {
  const isVendorScope = [APP_PREFIX, PRODUCT_LIB_PREFIX, TOOL_PREFIX].some((prefix) => file.startsWith(prefix));
  const isInAdapterPackage = !file.startsWith(TOOL_PREFIX) && isInAdapterDirectory({ file, adapterDirectories });
  const isInAdapter = ADAPTERS_FOLDER_PATTERN.test(file) || isInAdapterPackage;
  if (!isVendorScope || !SOURCE_PATTERN.test(file) || !isProductionSource({ file }) || isInAdapter) return [];
  if (VENDOR_HOST_LIST_FILES.includes(file)) return [];
  return descendantsOf({ node: sourceOf({ file, text }) })
    .flatMap((node) => registeredVendorHostsOf({ node }))
    .map((host) => ({ file, rule: Rule.Host, detail: `${host}: ${VENDOR_HOST_DETAIL}` }));
}

function registeredVendorHostsOf({ node }: { node: ts.Node }): string[] {
  if (!isStaticString(node) || !URL.canParse(node.text)) return [];
  const { host } = new URL(node.text);
  return REGISTERED_PROCESSOR_HOSTS.includes(host) ? [host] : [];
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

function moduleSpecifierDeclarationsOf({ file, text }: { file: string; text: string }): ModuleSpecifierDeclaration[] {
  return descendantsOf({ node: sourceOf({ file, text }) }).flatMap((node) => {
    if (ts.isCallExpression(node)) return dynamicImportOf({ call: node }).map((specifier) => ({ specifier, isTypeOnly: false }));
    if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) return [];
    if (node.moduleSpecifier === undefined || !ts.isStringLiteral(node.moduleSpecifier)) return [];
    const isTypeOnly = ts.isImportDeclaration(node) ? node.importClause?.isTypeOnly === true : node.isTypeOnly;
    return [{ specifier: node.moduleSpecifier.text, isTypeOnly }];
  });
}

function moduleSpecifiersOf({ file, text }: { file: string; text: string }): string[] {
  return moduleSpecifierDeclarationsOf({ file, text }).map(({ specifier }) => specifier);
}

function valueModuleSpecifiersOf({ file, text }: { file: string; text: string }): string[] {
  return moduleSpecifierDeclarationsOf({ file, text })
    .filter(({ isTypeOnly }) => !isTypeOnly)
    .map(({ specifier }) => specifier);
}

function dynamicImportOf({ call }: { call: ts.CallExpression }): string[] {
  if (call.expression.kind !== ts.SyntaxKind.ImportKeyword) return [];
  const [argument] = call.arguments;
  if (argument === undefined || !ts.isStringLiteral(argument)) return [];
  return [argument.text];
}

const PROCESSOR_ADAPTER_SPECIFIER_PATTERN = /-adapter$/;
const TEST_HELPER_PATTERN = /\/test\/(?:[^/]+\/)*[^/]+(?<!\.test\.ts)$/;
const ADAPTER_FOLDER_IMPORT_DETAIL = 'imports a module of an adapters folder';
const ADAPTER_UNIT_TEST_PATTERN = /-adapter(\.[\w-]+)?\.test\.ts$/;
const TEST_KIND_SUFFIX_PATTERN = /(\.[\w-]+)?\.test\.ts$/;
const CONTRACT_TEST_PATTERN = /\.contract\.test\.ts$/;

function isAdapterUnitTestImport({ file, specifier }: { file: string; specifier: string }): boolean {
  return ADAPTER_UNIT_TEST_PATTERN.test(file) && basename(specifier) === basename(file).replace(TEST_KIND_SUFFIX_PATTERN, '');
}

function isContractTestFile({ file }: { file: string }): boolean {
  return CONTRACT_TEST_PATTERN.test(file);
}

function isAdapterFolderImport({ file, specifier }: { file: string; specifier: string }): boolean {
  if (!specifier.startsWith('.')) return false;
  return SRC_ADAPTERS_FOLDER_PATTERN.test(posix.normalize(posix.join(posix.dirname(file), specifier)));
}

function isSameNameTestImport({ file, specifier }: { file: string; specifier: string }): boolean {
  return TEST_PATTERN.test(file) && basename(specifier) === basename(file).replace(TEST_KIND_SUFFIX_PATTERN, '');
}

function isReExportOnly({ file, text }: { file: string; text: string }): boolean {
  return sourceOf({ file, text }).statements.every((statement) => ts.isExportDeclaration(statement));
}

export function adapterFolderImportViolationsOf({
  file,
  text,
  compositionRoots,
  packageEntries = [],
}: {
  file: string;
  text: string;
  compositionRoots: string[];
  packageEntries?: string[];
}): Violation[] {
  if (!isWorkspaceSource({ file })) return [];
  if (compositionRoots.includes(file) || ADAPTERS_IN_PATH_PATTERN.test(file)) return [];
  if (packageEntries.includes(file) && isReExportOnly({ file, text })) return [];
  return moduleSpecifiersOf({ file, text })
    .filter((specifier) => isAdapterFolderImport({ file, specifier }))
    .map((specifier) => ({ file, rule: Rule.AdapterFolderImport, detail: `${specifier}: ${ADAPTER_FOLDER_IMPORT_DETAIL}` }));
}

function isAllowedAdapterImport({ file, specifier }: { file: string; specifier: string }): boolean {
  return isContractTestFile({ file }) || isAdapterUnitTestImport({ file, specifier });
}

function isExportedValueStatement({ statement }: { statement: ts.Statement }): boolean {
  if (ts.isExportDeclaration(statement)) return true;
  const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined;
  if (modifiers === undefined) return false;
  const isExported = modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
  return isExported && (ts.isEnumDeclaration(statement) || ts.isVariableStatement(statement));
}

export function adapterPlacementViolationsOf({ file }: { file: string }): Violation[] {
  if (!ADAPTER_NAMED_FILE_PATTERN.test(file) || ADAPTERS_FOLDER_PATTERN.test(file) || ADAPTERS_TYPES_FOLDER_PATTERN.test(file)) return [];
  return [{ file, rule: Rule.AdapterFile, detail: ADAPTER_FOLDER_DETAIL }];
}

function isAdapterCandidate({ file }: { file: string }): boolean {
  return (ADAPTER_FILE_PATTERN.test(file) || (ADAPTERS_FOLDER_PATTERN.test(file) && !TEST_PATTERN.test(file))) && !TEST_PATTERN.test(file);
}

const UPPER_CASE_INITIAL_PATTERN = /^[A-Z]/;

function isEnumMemberAccess({ node }: { node: ts.Expression }): boolean {
  return ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && UPPER_CASE_INITIAL_PATTERN.test(node.expression.text);
}

function adapterTransitionDetailsOf({ node }: { node: ts.Node }): string[] {
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.EqualsToken) return [];
  if (!ts.isPropertyAccessExpression(node.left) || !isEnumMemberAccess({ node: node.right })) return [];
  return [node.left.name.text];
}

export function adapterTransitionViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!isAdapterCandidate({ file })) return [];
  const details: string[] = [];
  const visit = (node: ts.Node): void => {
    details.push(...adapterTransitionDetailsOf({ node }));
    ts.forEachChild(node, visit);
  };
  visit(sourceOf({ file, text }));
  return details.map((detail) => ({ file, rule: Rule.AdapterTransition, detail }));
}

const ADAPTER_POLICY_WHILE_DETAIL = 'while';
const ADAPTER_POLICY_DO_DETAIL = 'do';
const ADAPTER_POLICY_FOR_DETAIL = 'for';
const ADAPTER_POLICY_CLASSIFICATION_DETAIL = 'failure classification';
const CLASSIFICATION_ENUM_NAMES: string[] = ['ProviderFailureKind', 'VerificationVerdictStatus'];

function adapterPolicyDetailsOf({ node }: { node: ts.Node }): string[] {
  if (ts.isWhileStatement(node)) return [ADAPTER_POLICY_WHILE_DETAIL];
  if (ts.isDoStatement(node)) return [ADAPTER_POLICY_DO_DETAIL];
  if (ts.isForStatement(node) || ts.isForInStatement(node)) return [ADAPTER_POLICY_FOR_DETAIL];
  if (ts.isForOfStatement(node) && node.awaitModifier === undefined) return [ADAPTER_POLICY_FOR_DETAIL];
  const isClassification =
    ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && CLASSIFICATION_ENUM_NAMES.includes(node.expression.text);
  if (isClassification) return [ADAPTER_POLICY_CLASSIFICATION_DETAIL];
  return [];
}

export function adapterPolicyViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!isAdapterCandidate({ file })) return [];
  const details: string[] = [];
  const visit = (node: ts.Node): void => {
    details.push(...adapterPolicyDetailsOf({ node }));
    ts.forEachChild(node, visit);
  };
  visit(sourceOf({ file, text }));
  return details.map((detail) => ({ file, rule: Rule.AdapterPolicy, detail }));
}

export function adapterFileViolationsOf({
  file,
  text,
  adapterDirectories = [],
  constantNames = [],
  siblingHelperNames = [],
  packageEntries = [],
}: {
  file: string;
  text: string;
  adapterDirectories?: string[];
  constantNames?: string[];
  siblingHelperNames?: string[];
  packageEntries?: string[];
}): Violation[] {
  if (file.startsWith(`${CORE_DIRECTORY}/`)) {
    return ADAPTER_FILE_PATTERN.test(file) ? [{ file, rule: Rule.AdapterFile, detail: ADAPTER_CORE_NAME_DETAIL }] : [];
  }
  if (!isAdapterCandidate({ file })) return [];
  const isPlacedInAllowedPackage = isInAdapterDirectory({ file, adapterDirectories });
  const placementViolations: Violation[] = isPlacedInAllowedPackage
    ? []
    : [{ file, rule: Rule.AdapterFile, detail: ADAPTER_PLACEMENT_DETAIL }];
  const statements = sourceOf({ file, text }).statements;
  const knownConstantNames = [...constantNames, ...localConstantNamesOf({ statements, constantNames })];
  const hasRuntimeExport = statements
    .filter((statement) => isExportedValueStatement({ statement }) && !isNamedIn({ statement, names: siblingHelperNames }))
    .some((statement) => !isConstantStatement({ statement, constantNames: knownConstantNames }));
  const isPackageEntryReExport = packageEntries.includes(file) && isReExportOnly({ file, text });
  const exportViolations: Violation[] =
    hasRuntimeExport && !isPackageEntryReExport ? [{ file, rule: Rule.AdapterFile, detail: ADAPTER_EXPORT_DETAIL }] : [];
  return [...placementViolations, ...exportViolations];
}

const PROMISE_TYPE_NAME = 'Promise';

function returnedTypeNameOf({ declaration }: { declaration: ts.FunctionDeclaration }): string | null {
  const returned = declaration.type;
  if (returned === undefined || !ts.isTypeReferenceNode(returned)) return null;
  if (returned.typeName.getText() !== PROMISE_TYPE_NAME) return returned.typeName.getText();
  const [awaited] = returned.typeArguments === undefined ? [] : returned.typeArguments;
  if (awaited === undefined || !ts.isTypeReferenceNode(awaited)) return null;
  return awaited.typeName.getText();
}

function isPortFunction({ declaration, domainPortNames }: { declaration: ts.FunctionDeclaration; domainPortNames: string[] }): boolean {
  const name = declaration.name === undefined ? '' : declaration.name.text;
  if (domainPortNames.some((portName) => `${SYSTEM_PREFIX}${portName}` === name)) return true;
  const returnedName = returnedTypeNameOf({ declaration });
  return returnedName !== null && domainPortNames.includes(returnedName);
}

function implementsPortOf({ declaration, domainPortNames }: { declaration: ts.ClassDeclaration; domainPortNames: string[] }): boolean {
  const implemented = declaration.heritageClauses === undefined ? [] : declaration.heritageClauses.flatMap((clause) => clause.types);
  return implemented.some((type) => domainPortNames.includes(type.expression.getText()));
}

function isExportedStatement({ statement }: { statement: ts.Statement }): boolean {
  const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined;
  return modifiers !== undefined && modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
}

export function adapterPortViolationsOf({
  file,
  text,
  domainPortNames,
  adapterDirectories = [],
  siblingHelperNames = [],
}: {
  file: string;
  text: string;
  domainPortNames: string[];
  adapterDirectories?: string[];
  siblingHelperNames?: string[];
}): Violation[] {
  if (!isAdapterCandidate({ file }) || !isInAdapterDirectory({ file, adapterDirectories })) return [];
  if (!PORT_ENFORCED_ADAPTER_ROOTS.some((root) => file.startsWith(root))) return [];
  return sourceOf({ file, text })
    .statements.filter((statement) => isExportedStatement({ statement }) && !isNamedIn({ statement, names: siblingHelperNames }))
    .flatMap((statement): ts.Statement[] => {
      if (ts.isFunctionDeclaration(statement)) return isPortFunction({ declaration: statement, domainPortNames }) ? [] : [statement];
      if (ts.isClassDeclaration(statement)) return implementsPortOf({ declaration: statement, domainPortNames }) ? [] : [statement];
      return [];
    })
    .map(() => ({ file, rule: Rule.AdapterFile, detail: ADAPTER_PORT_DETAIL }));
}

function isNamedIn({ statement, names }: { statement: ts.Statement; names: string[] }): boolean {
  const name = declaredNameOf({ statement });
  return name !== null && names.includes(name);
}

const ADAPTER_HELPER_DETAIL = 'exports a helper that code outside the adapters folder imports';
const ALL_IMPORTED_NAMES = '*';
const TOP_PACKAGE_SEGMENTS = 2;
const TS_EXTENSION_PATTERN = /\.ts$/;
const INDEX_SUFFIX_PATTERN = /\/index$/;

function moduleOf({ file }: { file: string }): string {
  return file.replace(TS_EXTENSION_PATTERN, '').replace(INDEX_SUFFIX_PATTERN, '');
}

function topPackageOf({ file }: { file: string }): string {
  return file.split('/').slice(0, TOP_PACKAGE_SEGMENTS).join('/');
}

function bindingNamesOf({ bindings }: { bindings: ts.NamedImportBindings | ts.NamedExportBindings | undefined }): string[] {
  if (bindings === undefined) return [];
  if (ts.isNamespaceImport(bindings) || ts.isNamespaceExport(bindings)) return [ALL_IMPORTED_NAMES];
  return bindings.elements.map((element) => (element.propertyName === undefined ? element.name.text : element.propertyName.text));
}

function moduleUsesOf({ file, specifier, names }: { file: string; specifier: string; names: string[] }): ModuleUse[] {
  if (!specifier.startsWith('.')) return [];
  const module = moduleOf({ file: posix.normalize(posix.join(posix.dirname(file), specifier)) });
  return names.map((name) => ({ importer: file, module, name }));
}

function moduleUsesInFileOf({ file, text }: { file: string; text: string }): ModuleUse[] {
  return sourceOf({ file, text }).statements.flatMap((statement) => {
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      return moduleUsesOf({
        file,
        specifier: statement.moduleSpecifier.text,
        names: bindingNamesOf({ bindings: statement.importClause?.namedBindings }),
      });
    }
    if (ts.isExportDeclaration(statement) && statement.moduleSpecifier !== undefined && ts.isStringLiteral(statement.moduleSpecifier)) {
      return moduleUsesOf({ file, specifier: statement.moduleSpecifier.text, names: bindingNamesOf({ bindings: statement.exportClause }) });
    }
    return [];
  });
}

function isSiblingUse({ use, file }: { use: ModuleUse; file: string }): boolean {
  return ADAPTERS_IN_PATH_PATTERN.test(use.importer) && topPackageOf({ file: use.importer }) === topPackageOf({ file });
}

function isHelperStatement({ statement, domainPortNames }: { statement: ts.Statement; domainPortNames: string[] }): boolean {
  if (ts.isFunctionDeclaration(statement)) return !isPortFunction({ declaration: statement, domainPortNames });
  if (ts.isClassDeclaration(statement)) return !implementsPortOf({ declaration: statement, domainPortNames });
  return ts.isVariableStatement(statement);
}

function helperNamesOf({ file, text, domainPortNames }: { file: string; text: string; domainPortNames: string[] }): string[] {
  return sourceOf({ file, text })
    .statements.filter((statement) => isExportedStatement({ statement }) && isHelperStatement({ statement, domainPortNames }))
    .filter((statement) => !isConstantStatement({ statement, constantNames: [] }))
    .map((statement) => declaredNameOf({ statement }))
    .filter((name): name is string => name !== null);
}

function adapterFolderSourcesOf({ sources }: { sources: { file: string; text: string }[] }): { file: string; text: string }[] {
  return sources.filter(({ file }) => SOURCE_PATTERN.test(file) && isAdapterCandidate({ file }));
}

function siblingHelperNamesOf({
  sources,
  domainPortNames,
}: {
  sources: { file: string; text: string }[];
  domainPortNames: string[];
}): Map<string, string[]> {
  const uses = sources.filter(({ file }) => SOURCE_PATTERN.test(file)).flatMap(moduleUsesInFileOf);
  return new Map(
    adapterFolderSourcesOf({ sources }).map(({ file, text }): [string, string[]] => {
      const module = moduleOf({ file });
      const sharedNames = helperNamesOf({ file, text, domainPortNames }).filter((name) => {
        const namedUses = uses.filter((use) => use.module === module && (use.name === name || use.name === ALL_IMPORTED_NAMES));
        return namedUses.length > 0 && namedUses.every((use) => isSiblingUse({ use, file }));
      });
      return [file, sharedNames];
    }),
  );
}

export function helperImportViolationsOf({
  sources,
  domainPortNames,
}: {
  sources: { file: string; text: string }[];
  domainPortNames: string[];
}): Violation[] {
  const uses = sources.filter(({ file }) => SOURCE_PATTERN.test(file)).flatMap(moduleUsesInFileOf);
  return adapterFolderSourcesOf({ sources }).flatMap(({ file, text }) => {
    const module = moduleOf({ file });
    return helperNamesOf({ file, text, domainPortNames })
      .filter((name) =>
        uses.some((use) => use.module === module && (use.name === name || use.name === ALL_IMPORTED_NAMES) && !isSiblingUse({ use, file })),
      )
      .map(() => ({ file, rule: Rule.AdapterFile, detail: ADAPTER_HELPER_DETAIL }));
  });
}

function helperNamesForFile({ file, siblingHelpers }: { file: string; siblingHelpers: Map<string, string[]> }): string[] {
  const names = siblingHelpers.get(file);
  return names === undefined ? [] : names;
}

export function processorImportViolationsOf({
  file,
  text,
  adapterDirectories = [],
  compositionRoots,
}: {
  file: string;
  text: string;
  adapterDirectories?: string[];
  compositionRoots: string[];
}): Violation[] {
  if (!isWorkspaceSource({ file })) return [];
  const isRoot = compositionRoots.includes(file);
  const isInsideAdapters = ADAPTERS_IN_PATH_PATTERN.test(file);
  return moduleSpecifiersOf({ file, text })
    .filter((specifier) => {
      if (isRoot) return false;
      if (isInsideAdapters) return false;
      if (specifier === PROCESSOR_MODULE) return !isAdapterFile({ file, adapterDirectories }) && !ADAPTER_UNIT_TEST_PATTERN.test(file);
      return PROCESSOR_ADAPTER_SPECIFIER_PATTERN.test(specifier) && !isAllowedAdapterImport({ file, specifier });
    })
    .map((detail) => ({ file, rule: Rule.Processor, detail }));
}

export function environmentViolationsOf({
  file,
  text,
  adapterDirectories = [],
  compositionRoots,
}: {
  file: string;
  text: string;
  adapterDirectories?: string[];
  compositionRoots: string[];
}): Violation[] {
  if (!isProductionSource({ file }) || isCompositionOrAdapter({ file, adapterDirectories, compositionRoots })) return [];
  return descendantsOf({ node: sourceOf({ file, text }) })
    .flatMap((node) => (ts.isParameter(node) ? environmentTypeOf({ parameter: node }) : []))
    .map((detail) => ({ file, rule: Rule.Environment, detail }));
}

function environmentTypeOf({ parameter }: { parameter: ts.ParameterDeclaration }): string[] {
  if (parameter.type === undefined || !ts.isTypeReferenceNode(parameter.type)) return [];
  const typeName = parameter.type.typeName.getText();
  return ENVIRONMENT_TYPE_NAMES.includes(typeName) ? [typeName] : [];
}

function isUnknownCast({ node }: { node: ts.Node }): boolean {
  return ts.isAsExpression(node) && ts.isAsExpression(node.expression) && node.expression.type.kind === ts.SyntaxKind.UnknownKeyword;
}

export function castViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!isAppOrLibSource({ file })) return [];
  return descendantsOf({ node: sourceOf({ file, text }) })
    .filter((node) => isUnknownCast({ node }))
    .map(() => ({ file, rule: Rule.Cast, detail: UNKNOWN_CAST_DETAIL }));
}

function isEmptyLiteral({ node }: { node: ts.Expression }): boolean {
  if (ts.isStringLiteral(node)) return node.text === '';
  if (ts.isNumericLiteral(node)) return node.text === '0';
  if (ts.isArrayLiteralExpression(node)) return node.elements.length === 0;
  if (ts.isObjectLiteralExpression(node)) return node.properties.length === 0;
  return false;
}

export function fallbackViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!isAppOrLibSource({ file })) return [];
  const sourceFile = sourceOf({ file, text });
  return descendantsOf({ node: sourceFile })
    .filter(
      (node): node is ts.BinaryExpression => ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken,
    )
    .filter(({ right }) => isEmptyLiteral({ node: right }))
    .map(({ right }) => ({ file, rule: Rule.Fallback, detail: right.getText() }));
}

export function patchViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!isAppOrLibSource({ file })) return [];
  return descendantsOf({ node: sourceOf({ file, text }) })
    .filter(
      (node) =>
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(node.left) &&
        node.left.name.text === REGISTERED_TOOL_MEMBER,
    )
    .map(() => ({ file, rule: Rule.Patch, detail: REGISTERED_TOOL_MEMBER }));
}

function isFilteredGraphEdgeRead({ call }: { call: ts.CallExpression }): boolean {
  const [request] = call.arguments;
  if (request === undefined || !ts.isObjectLiteralExpression(request)) return false;
  return request.properties.some((property) => {
    if (ts.isShorthandPropertyAssignment(property)) return property.name.text === VISIBILITY_PROPERTY;
    return ts.isPropertyAssignment(property) && property.name.getText() === VISIBILITY_PROPERTY;
  });
}

export function graphEdgeReadViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!isAppOrLibSource({ file })) return [];
  return descendantsOf({ node: sourceOf({ file, text }) })
    .filter(ts.isCallExpression)
    .filter(
      (call) =>
        ts.isPropertyAccessExpression(call.expression) &&
        GRAPH_EDGE_READ_METHODS.includes(call.expression.name.text) &&
        !isFilteredGraphEdgeRead({ call }),
    )
    .map((call) => ({
      file,
      rule: Rule.GraphEdgeRead,
      detail: ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : '',
    }));
}

function namesMatchedBy({ text, pattern }: { text: string; pattern: RegExp }): string[] {
  return [...text.matchAll(pattern)].flatMap((match) => (match[1] === undefined ? [] : [match[1]]));
}

function exportedSystemNamesOf({ sources }: { sources: { file: string; text: string }[] }): string[] {
  return sources.flatMap(({ text }) => namesMatchedBy({ text, pattern: SYSTEM_EXPORT_PATTERN }));
}

export function portNamesOf({ sources }: { sources: { file: string; text: string }[] }): string[] {
  const exportedSystemNames = exportedSystemNamesOf({ sources });
  const coreTypeNames = sources
    .filter(({ file }) => file.startsWith(`${CORE_DIRECTORY}/src/`))
    .flatMap(({ text }) => namesMatchedBy({ text, pattern: CORE_TYPE_EXPORT_PATTERN }));
  return coreTypeNames.filter((name) => exportedSystemNames.includes(`${SYSTEM_PREFIX}${name}`));
}

function domainPortNamesOf({ sources }: { sources: { file: string; text: string }[] }): string[] {
  return sources
    .filter(({ file }) => isProductionSource({ file }) && !ADAPTERS_FOLDER_PATTERN.test(file))
    .flatMap(({ text }) => namesMatchedBy({ text, pattern: EXPORTED_TYPE_PATTERN }));
}

function portSystemNamesOf({ sources }: { sources: { file: string; text: string }[] }): string[] {
  return portNamesOf({ sources }).map((name) => `${SYSTEM_PREFIX}${name}`);
}

export function portShadowViolationsOf({ file, text, portNames }: { file: string; text: string; portNames: string[] }): Violation[] {
  if (!isProductionSource({ file }) || file.startsWith(`${CORE_DIRECTORY}/`)) return [];
  return namesMatchedBy({ text, pattern: EXPORTED_TYPE_PATTERN })
    .filter((name) => portNames.includes(name))
    .map((detail) => ({ file, rule: Rule.PortShadow, detail }));
}

export function hostRegistryViolationsOf({ hosts }: { hosts: string[] }): Violation[] {
  return hosts.filter((host) => !HOSTNAME_PATTERN.test(host)).map((detail) => ({ file: PROCESSOR_REGISTRY_FILE, rule: Rule.Host, detail }));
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

const MEDIA_TOOL_TOKENS: string[] = ['ffmpeg', 'ffprobe', 'pdfinfo', 'pdftoppm', 'pdftotext'];

const PROVIDER_TOKENS: string[] = ['jev', 'typesafe', 'openrouter', 'qwen', 'whisper', 'workers ai', 'cloudflare ai'];

const VENDOR_NAMES: string[] = [...REGISTERED_PROCESSOR_NAMES, ...VENDOR_TOKENS, ...PROVIDER_TOKENS].map((name) =>
  normalizedNameOf({ text: name }),
);

const PROVIDER_NAMES: string[] = PROVIDER_TOKENS.map((name) => normalizedNameOf({ text: name }));

const MEDIA_TOOL_NAMES: string[] = MEDIA_TOOL_TOKENS.map((name) => normalizedNameOf({ text: name }));

const VENDOR_IDENTIFIER = 'container';
const BUSINESS_PACKAGE_PATTERN = /^(apps\/[^/]+|libs\/(client|store-sqlite))\//;

const VENDOR_HOSTS: string[] = REGISTERED_PROCESSOR_HOSTS.map((host) => host.toLowerCase());

const VENDOR_BINDINGS: string[] = REGISTERED_PROCESSOR_BINDINGS.map((binding) => binding.toLowerCase());

function isCoreFile({ file }: { file: string }): boolean {
  return file.startsWith(`${CORE_DIRECTORY}/`);
}

function namesOf({ file }: { file: string }): string[] {
  if (isCoreFile({ file })) return VENDOR_NAMES;
  return PROVIDER_NAMES;
}

function namesVendorOf({ file, text }: { file: string; text: string }): boolean {
  const normalized = normalizedNameOf({ text });
  const names = namesOf({ file });
  return names.some((name) => normalized.includes(name));
}

function hostsVendorOf({ text }: { text: string }): boolean {
  const lowered = text.toLowerCase();
  return VENDOR_HOSTS.some((host) => (host.includes('.') ? lowered.includes(host) : lowered === host));
}

function bindsVendorOf({ text }: { text: string }): boolean {
  return VENDOR_BINDINGS.includes(text.toLowerCase());
}

function vendorTokenOf({ file, node }: { file: string; node: ts.Node }): string | null {
  if (ts.isIdentifier(node))
    return namesVendorOf({ file, text: node.text }) || (isCoreFile({ file }) && node.text === VENDOR_IDENTIFIER) ? node.text : null;
  if (!ts.isStringLiteral(node) && !ts.isNoSubstitutionTemplateLiteral(node)) return null;
  return namesVendorOf({ file, text: node.text }) || hostsVendorOf({ text: node.text }) || bindsVendorOf({ text: node.text })
    ? node.text
    : null;
}

function isVendorExemptFile({ file, compositionRoots }: { file: string; compositionRoots: string[] }): boolean {
  return SRC_ADAPTERS_FOLDER_PATTERN.test(file) || compositionRoots.includes(file);
}

function isBusinessFile({ file }: { file: string }): boolean {
  return file.startsWith(`${CORE_DIRECTORY}/src/`) || (BUSINESS_PACKAGE_PATTERN.test(file) && !TEST_PATTERN.test(file));
}

function isMediaToolScope({ file }: { file: string }): boolean {
  return !SRC_ADAPTERS_FOLDER_PATTERN.test(file) && !TEST_ROOT_PATTERN.test(file) && !file.startsWith(ARCHITECTURE_DIRECTORY_PREFIX);
}

function mediaToolTokenOf({ node }: { node: ts.Node }): string | null {
  const isNamed = ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
  if (!isNamed) return null;
  const normalized = normalizedNameOf({ text: node.text });
  return MEDIA_TOOL_NAMES.some((name) => normalized.includes(name)) ? node.text : null;
}

export function vendorNameViolationsOf({
  file,
  text,
  compositionRoots,
}: {
  file: string;
  text: string;
  compositionRoots: string[];
}): Violation[] {
  if (isVendorExemptFile({ file, compositionRoots })) return [];
  const nodes = descendantsOf({ node: sourceOf({ file, text }) });
  const businessTokens = isBusinessFile({ file }) ? nodes.map((node) => vendorTokenOf({ file, node })) : [];
  const mediaToolTokens = isMediaToolScope({ file }) ? nodes.map((node) => mediaToolTokenOf({ node })) : [];
  return [...businessTokens, ...mediaToolTokens]
    .flatMap((token) => (token === null ? [] : [token]))
    .map((detail) => ({ file, rule: Rule.VendorName, detail }));
}

const SKIPPED_DIRECTORIES: string[] = ['node_modules', 'dist'];

async function textOf({ fileSystem, path }: { fileSystem: FileSystem; path: string }): Promise<string> {
  return fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow });
}

async function filesUnderOf({
  fileSystem,
  directory,
  prefix,
}: {
  fileSystem: FileSystem;
  directory: string;
  prefix: string;
}): Promise<string[]> {
  const entries = await fileSystem.entriesOf({ path: directory });
  const nested = await Promise.all(
    entries
      .filter(({ kind, name }) => kind === FileEntryKind.Directory && !SKIPPED_DIRECTORIES.includes(name))
      .map(({ name }) => filesUnderOf({ fileSystem, directory: join(directory, name), prefix: posix.join(prefix, name) })),
  );
  const own = entries.filter(({ kind }) => kind === FileEntryKind.File).map(({ name }) => posix.join(prefix, name));
  return [...own, ...nested.flat()];
}

async function wranglerConfigsOf({ root, fileSystem }: { root: string; fileSystem: FileSystem }): Promise<string[]> {
  const files = await filesUnderOf({ fileSystem, directory: join(root, 'apps'), prefix: 'apps' });
  return files.filter((file) => isWranglerConfig({ file }));
}

export async function sourceFilesOf({ root, fileSystem }: { root: string; fileSystem: FileSystem }): Promise<string[]> {
  const perRoot = await Promise.all(
    SOURCE_ROOTS.map(async (sourceRoot) => {
      const directory = join(root, sourceRoot);
      if (!(await fileSystem.existsOf({ path: directory }))) return [];
      const files = await filesUnderOf({ fileSystem, directory, prefix: sourceRoot });
      return files.filter((file) => SOURCE_PATTERN.test(file));
    }),
  );
  return perRoot.flat();
}

async function packageManifestFilesOf({ root, fileSystem }: { root: string; fileSystem: FileSystem }): Promise<string[]> {
  const perRoot = await Promise.all(
    SOURCE_ROOTS.map(async (sourceRoot) => {
      const directory = join(root, sourceRoot);
      if (!(await fileSystem.existsOf({ path: directory }))) return [];
      const names = await fileSystem.listNames({ path: directory });
      const files = names.map((name) => `${sourceRoot}/${name}/${PACKAGE_MANIFEST_NAME}`);
      const present = await Promise.all(files.map((file) => fileSystem.existsOf({ path: join(root, file) })));
      return files.filter((_file, index) => present[index]);
    }),
  );
  return perRoot.flat();
}

async function packageManifestsOf({
  root,
  fileSystem,
}: {
  root: string;
  fileSystem: FileSystem;
}): Promise<{ file: string; text: string }[]> {
  const files = await packageManifestFilesOf({ root, fileSystem });
  return Promise.all(files.map(async (file) => ({ file, text: await textOf({ fileSystem, path: join(root, file) }) })));
}

function packageDirsOf({ manifests }: { manifests: { file: string; text: string }[] }): Record<string, string> {
  return manifests
    .map(({ file, text }) => [(JSON.parse(text) as { name: string }).name.replace(WORKSPACE_SCOPE, ''), dirname(file)] as const)
    .reduce<Record<string, string>>((all, [name, dir]) => ({ ...all, [name]: dir }), {});
}

function roleOf({ text }: { text: string }): PackageRole | undefined {
  const manifest = JSON.parse(text) as { akasha?: { role?: PackageRole } };
  return manifest.akasha === undefined ? undefined : manifest.akasha.role;
}

export function adapterDirectoriesOf({ manifests }: { manifests: { file: string; text: string }[] }): string[] {
  return manifests.filter(({ text }) => roleOf({ text }) === PackageRole.Adapter).map(({ file }) => dirname(file));
}

export function packageRoleViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (basename(file) !== PACKAGE_MANIFEST_NAME || !file.startsWith(`${CORE_DIRECTORY}/`)) return [];
  return roleOf({ text }) === PackageRole.Adapter ? [{ file, rule: Rule.AdapterFile, detail: CORE_ADAPTER_ROLE_DETAIL }] : [];
}

function allowKeyOf({ file, rule, detail }: { file: string; rule: Rule; detail: string }): string {
  return `${file}|${rule}|${detail}`;
}

async function runtimeAllowListOf({ root, fileSystem }: { root: string; fileSystem: FileSystem }): Promise<string[]> {
  const { packages } = JSON.parse(await textOf({ fileSystem, path: join(root, RUNTIME_DEPENDENCIES_PATH) })) as {
    packages: { name: string }[];
  };
  return packages.map(({ name }) => name);
}

async function vitestConfigsOf({ root, fileSystem }: { root: string; fileSystem: FileSystem }): Promise<string[]> {
  const perRoot = await Promise.all(
    SOURCE_ROOTS.map(async (sourceRoot) => {
      const files = await filesUnderOf({ fileSystem, directory: join(root, sourceRoot), prefix: sourceRoot });
      return files.filter((file) => isVitestConfig({ file }));
    }),
  );
  return perRoot.flat();
}

async function runtimeManifestsOf({ root, fileSystem }: { root: string; fileSystem: FileSystem }): Promise<string[]> {
  const files = RUNTIME_PACKAGE_DIRECTORIES.map((directory) => `${directory}/package.json`);
  const present = await Promise.all(files.map((file) => fileSystem.existsOf({ path: join(root, file) })));
  return files.filter((_file, index) => present[index]);
}

const ROOT_CONTENT_DETAIL = 'exports domain logic from a composition root; roots hold only wiring';
const ROOT_WIRING_BASE_PATTERN = /BrainStore|MediaPreparationContainer|DurableObject/;
const ENVIRONMENT_PARAMETER_PATTERN = /\benv\b/;

function isWiringClass({ declaration, sourceFile }: { declaration: ts.ClassDeclaration; sourceFile: ts.SourceFile }): boolean {
  const heritage = declaration.heritageClauses;
  if (heritage === undefined) return false;
  return heritage.some((clause) => ROOT_WIRING_BASE_PATTERN.test(clause.getText(sourceFile)));
}

const ADAPTER_IMPORT_PREFIX = '.';
const PACKAGE_ADAPTERS_SUBPATH_PATTERN = /^@[^/]+\/[^/]+\/adapters(\/[^/]+)?$/;

function isAdapterFolderPath({ file, specifier }: { file: string; specifier: string }): boolean {
  if (PACKAGE_ADAPTERS_SUBPATH_PATTERN.test(specifier)) return true;
  return specifier.startsWith(ADAPTER_IMPORT_PREFIX) && ADAPTERS_IN_PATH_PATTERN.test(posix.join(posix.dirname(file), specifier));
}

function importedAdapterNamesOf({ file, sourceFile }: { file: string; sourceFile: ts.SourceFile }): string[] {
  return sourceFile.statements
    .filter(ts.isImportDeclaration)
    .filter(
      (declaration) =>
        ts.isStringLiteral(declaration.moduleSpecifier) && isAdapterFolderPath({ file, specifier: declaration.moduleSpecifier.text }),
    )
    .flatMap((declaration) => importedNamesOf({ clause: declaration.importClause }));
}

function parameterBindingNamesOf({ name }: { name: ts.BindingName }): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  if (!ts.isObjectBindingPattern(name)) return [];
  return name.elements.flatMap((element) => parameterBindingNamesOf({ name: element.name }));
}

function returnedExpressionOfBlock({ block }: { block: ts.Block }): ts.Expression | undefined {
  if (block.statements.length !== 1) return undefined;
  const [onlyStatement] = block.statements;
  if (onlyStatement === undefined || !ts.isReturnStatement(onlyStatement)) return undefined;
  return onlyStatement.expression;
}

function returnedObjectOf({ body }: { body: ts.ConciseBody | undefined }): ts.ObjectLiteralExpression | undefined {
  if (body === undefined) return undefined;
  const returned = ts.isBlock(body) ? returnedExpressionOfBlock({ block: body }) : body;
  if (returned === undefined) return undefined;
  const expression = ts.isParenthesizedExpression(returned) ? returned.expression : returned;
  return ts.isObjectLiteralExpression(expression) ? expression : undefined;
}

function isWiringValue({
  value,
  adapterNames,
  parameterNames,
}: {
  value: ts.Expression;
  adapterNames: string[];
  parameterNames: string[];
}): boolean {
  if (ts.isIdentifier(value)) return parameterNames.includes(value.text);
  return ts.isCallExpression(value) && ts.isIdentifier(value.expression) && adapterNames.includes(value.expression.text);
}

function isWiringProperty({
  property,
  adapterNames,
  parameterNames,
}: {
  property: ts.ObjectLiteralElementLike;
  adapterNames: string[];
  parameterNames: string[];
}): boolean {
  if (ts.isShorthandPropertyAssignment(property)) return parameterNames.includes(property.name.text);
  if (!ts.isPropertyAssignment(property)) return false;
  return isWiringValue({ value: property.initializer, adapterNames, parameterNames });
}

function isWiringBody({
  file,
  parameters,
  body,
  sourceFile,
}: {
  file: string;
  parameters: ts.NodeArray<ts.ParameterDeclaration>;
  body: ts.ConciseBody | undefined;
  sourceFile: ts.SourceFile;
}): boolean {
  const returned = returnedObjectOf({ body });
  if (returned === undefined || returned.properties.length === 0) return false;
  const adapterNames = importedAdapterNamesOf({ file, sourceFile });
  const parameterNames = parameters.flatMap((parameter) => parameterBindingNamesOf({ name: parameter.name }));
  return returned.properties.every((property) => isWiringProperty({ property, adapterNames, parameterNames }));
}

function isWiringFunction({
  file,
  declaration,
  sourceFile,
}: {
  file: string;
  declaration: ts.FunctionDeclaration;
  sourceFile: ts.SourceFile;
}): boolean {
  if (declaration.parameters.some((parameter) => ENVIRONMENT_PARAMETER_PATTERN.test(parameter.getText(sourceFile)))) return true;
  return isWiringBody({ file, parameters: declaration.parameters, body: declaration.body, sourceFile });
}

function isWiringVariable({
  file,
  statement,
  sourceFile,
}: {
  file: string;
  statement: ts.VariableStatement;
  sourceFile: ts.SourceFile;
}): boolean {
  return statement.declarationList.declarations.every(
    (declaration) =>
      declaration.initializer !== undefined &&
      ts.isArrowFunction(declaration.initializer) &&
      isWiringBody({ file, parameters: declaration.initializer.parameters, body: declaration.initializer.body, sourceFile }),
  );
}

function isDomainExportStatement({
  file,
  statement,
  sourceFile,
}: {
  file: string;
  statement: ts.Statement;
  sourceFile: ts.SourceFile;
}): boolean {
  if (ts.isTypeAliasDeclaration(statement) || ts.isInterfaceDeclaration(statement)) return false;
  const modifiers = ts.canHaveModifiers(statement) ? ts.getModifiers(statement) : undefined;
  if (modifiers === undefined) return false;
  const isExported = modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
  if (!isExported) return false;
  if (ts.isClassDeclaration(statement)) return !isWiringClass({ declaration: statement, sourceFile });
  if (ts.isFunctionDeclaration(statement)) return !isWiringFunction({ file, declaration: statement, sourceFile });
  if (ts.isVariableStatement(statement)) return !isWiringVariable({ file, statement, sourceFile });
  return ts.isEnumDeclaration(statement);
}

const ROOT_LOGIC_DETAIL = 'control flow or storage access in a composition root; roots hold only wiring';
const ROOT_LOGIC_CALL_NAMES: string[] = ['catch', 'then', 'put', 'delete'];

function isRootLogicNode({ node }: { node: ts.Node }): boolean {
  if (ts.isTryStatement(node) || ts.isIfStatement(node) || ts.isSwitchStatement(node) || ts.isConditionalExpression(node)) return true;
  if (ts.isForStatement(node) || ts.isForOfStatement(node) || ts.isForInStatement(node) || ts.isWhileStatement(node)) return true;
  return (
    ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ROOT_LOGIC_CALL_NAMES.includes(node.expression.name.text)
  );
}

export function workerEntryLogicViolationsOf({
  file,
  text,
  workerEntries,
}: {
  file: string;
  text: string;
  workerEntries: string[];
}): Violation[] {
  if (!workerEntries.includes(file)) return [];
  return descendantsOf({ node: sourceOf({ file, text }) })
    .filter((node) => isRootLogicNode({ node }))
    .map(() => ({ file, rule: Rule.RootContent, detail: ROOT_LOGIC_DETAIL }));
}

export function rootContentViolationsOf({
  file,
  text,
  compositionRoots,
}: {
  file: string;
  text: string;
  compositionRoots: string[];
}): Violation[] {
  if (!compositionRoots.includes(file)) return [];
  const sourceFile = sourceOf({ file, text });
  return sourceFile.statements
    .filter((statement) => isDomainExportStatement({ file, statement, sourceFile }))
    .map(() => ({ file, rule: Rule.RootContent, detail: ROOT_CONTENT_DETAIL }));
}

const ROOT_REEXPORT_DETAIL =
  'a composition root re-exports an adapter; only the classes a wrangler binding declares may be exported from the entry';

export function rootReexportViolationsOf({
  file,
  text,
  compositionRoots,
  durableObjectClassNames,
}: {
  file: string;
  text: string;
  compositionRoots: string[];
  durableObjectClassNames: string[];
}): Violation[] {
  if (!compositionRoots.includes(file)) return [];
  return sourceOf({ file, text })
    .statements.filter(ts.isExportDeclaration)
    .filter(
      (declaration) =>
        declaration.moduleSpecifier !== undefined &&
        ts.isStringLiteral(declaration.moduleSpecifier) &&
        isAdapterFolderPath({ file, specifier: declaration.moduleSpecifier.text }),
    )
    .flatMap((declaration) => {
      const clause = declaration.exportClause;
      if (clause === undefined || !ts.isNamedExports(clause)) return [{ file, rule: Rule.RootReexport, detail: ROOT_REEXPORT_DETAIL }];
      return clause.elements
        .filter((element) => !durableObjectClassNames.includes(element.name.text))
        .map(() => ({ file, rule: Rule.RootReexport, detail: ROOT_REEXPORT_DETAIL }));
    });
}

const PROMPT_FILE_SUFFIX = '.prompt.ts';
const PROMPTS_FOLDER_PATTERN = /(^|\/)src\/prompts\//;
const PROMPT_LOCATION_DETAIL = 'prompt files live only in src/prompts';
const PROMPT_MODULE_SUFFIX = '.prompt';
const PROMPT_XML_TAG_PATTERN = /<(role|task|rules|examples|output)>/;
const PROMPT_IMPORT_MODULE_PATTERN = /^@akasha\/core$|(^|[\/-])(constants|contract|tool)$/;
const SYSTEM_MESSAGE_ROLE = 'system';
const USER_MESSAGE_ROLE = 'user';
const PROMPT_JOIN_METHOD = 'join';
const REQUIRE_FUNCTION = 'require';
const ROLE_PROPERTY = 'role';
const TEXT_PART_PROPERTY = 'text';
const CONTENT_PROPERTY = 'content';
const PROMPT_XML_DETAIL = 'prompt XML tag outside a prompt file';
const SYSTEM_CONTENT_DETAIL = 'system message content is not from a prompt file';
const ADAPTER_CONTENT_DETAIL = 'adapter message content must be a port parameter, not a literal or a prompt';
const PROMPT_IMPORT_DETAIL = 'prompt file imports outside constants, core and types';
const PROMPT_EXPORT_DETAIL = 'prompt file exports a value that is not text';
const REGISTRATION_METHOD_NAMES = ['registerTool', 'registerPrompt', 'registerResource'];
const DESCRIPTION_PROPERTY = 'description';
const DESCRIPTION_DETAIL = 'tool, prompt or resource description is a literal outside src/prompts';

function isPromptImportModule({ specifier }: { specifier: string }): boolean {
  return PROMPT_IMPORT_MODULE_PATTERN.test(specifier) || specifier.endsWith(PROMPT_MODULE_SUFFIX);
}

function isExportedNode({ node }: { node: ts.Node }): boolean {
  const modifiers = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  if (modifiers === undefined) return false;
  return modifiers.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword);
}

function promptScopeOf({ source }: { source: ts.SourceFile }): PromptScope {
  const declarations = new Map<string, ts.Expression>();
  source.statements.filter(ts.isVariableStatement).forEach((statement) =>
    statement.declarationList.declarations.forEach((declaration) => {
      if (ts.isIdentifier(declaration.name) && declaration.initializer !== undefined)
        declarations.set(declaration.name.text, declaration.initializer);
    }),
  );
  return { declarations, imported: importedValueNamesOf({ source }) };
}

function importedValueNamesOf({ source }: { source: ts.SourceFile }): Set<string> {
  return new Set(
    source.statements.filter(ts.isImportDeclaration).flatMap((declaration) => {
      const clause = declaration.importClause;
      if (!ts.isStringLiteral(declaration.moduleSpecifier) || clause === undefined || clause.isTypeOnly) return [];
      if (!isPromptImportModule({ specifier: declaration.moduleSpecifier.text })) return [];
      const named =
        clause.namedBindings !== undefined && ts.isNamedImports(clause.namedBindings)
          ? clause.namedBindings.elements.filter((element) => !element.isTypeOnly).map((element) => element.name.text)
          : [];
      return [...(clause.name === undefined ? [] : [clause.name.text]), ...named];
    }),
  );
}

function isJoinedTextOf({ node, scope, visited }: { node: ts.CallExpression; scope: PromptScope; visited: Set<string> }): boolean {
  const callee = node.expression;
  if (!ts.isPropertyAccessExpression(callee) || callee.name.text !== PROMPT_JOIN_METHOD) return false;
  return ts.isArrayLiteralExpression(callee.expression) && isPromptTextValue({ node: callee.expression, scope, visited });
}

function isTextIdentifier({ name, scope, visited }: { name: string; scope: PromptScope; visited: Set<string> }): boolean {
  if (scope.imported.has(name)) return true;
  const declaration = scope.declarations.get(name);
  if (declaration === undefined || visited.has(name)) return false;
  return isPromptTextValue({ node: declaration, scope, visited: new Set([...visited, name]) });
}

function isPromptTextValue({ node, scope, visited }: { node: ts.Expression; scope: PromptScope; visited: Set<string> }): boolean {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return true;
  if (ts.isIdentifier(node)) return isTextIdentifier({ name: node.text, scope, visited });
  if (ts.isTemplateExpression(node))
    return node.templateSpans.every((span) => isPromptTextValue({ node: span.expression, scope, visited }));
  if (ts.isPropertyAccessExpression(node)) return isPromptTextValue({ node: node.expression, scope, visited });
  if (ts.isCallExpression(node)) return isJoinedTextOf({ node, scope, visited });
  if (ts.isObjectLiteralExpression(node)) {
    return node.properties.every(
      (property) => ts.isPropertyAssignment(property) && isPromptTextValue({ node: property.initializer, scope, visited }),
    );
  }
  if (ts.isArrayLiteralExpression(node)) return node.elements.every((element) => isPromptTextValue({ node: element, scope, visited }));
  return ts.isArrowFunction(node) || ts.isFunctionExpression(node);
}

function concatenatedTextOf({ node }: { node: ts.Expression }): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.PlusToken) return null;
  const left = concatenatedTextOf({ node: node.left });
  const right = concatenatedTextOf({ node: node.right });
  return left === null || right === null ? null : left + right;
}

function isConcatenatedXmlTag({ node }: { node: ts.Node }): boolean {
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.PlusToken) return false;
  if (ts.isBinaryExpression(node.parent) && node.parent.operatorToken.kind === ts.SyntaxKind.PlusToken) return false;
  const folded = concatenatedTextOf({ node });
  return folded !== null && PROMPT_XML_TAG_PATTERN.test(folded);
}

function isPromptExportValid({ statement, scope }: { statement: ts.Statement; scope: PromptScope }): boolean {
  if (ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement)) return !isExportedNode({ node: statement });
  if (!ts.isVariableStatement(statement) || !isExportedNode({ node: statement })) return true;
  return statement.declarationList.declarations.every(
    (declaration) =>
      declaration.initializer !== undefined && isPromptTextValue({ node: declaration.initializer, scope, visited: new Set<string>() }),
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

function hasMessageRole({ node, role }: { node: ts.ObjectLiteralExpression; role: string }): boolean {
  return node.properties.some((property) => {
    if (!ts.isPropertyAssignment(property) || keyOf({ property }) !== ROLE_PROPERTY) return false;
    const roleNode = unwrappedOf({ node: property.initializer });
    return ts.isStringLiteral(roleNode) && roleNode.text === role;
  });
}

function isSystemMessage({ node }: { node: ts.ObjectLiteralExpression }): boolean {
  return hasMessageRole({ node, role: SYSTEM_MESSAGE_ROLE });
}

function bindingPatternNamesOf({ name }: { name: ts.BindingName }): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) => (ts.isBindingElement(element) ? bindingPatternNamesOf({ name: element.name }) : []));
}

function parameterNamesOf({ source }: { source: ts.SourceFile }): Set<string> {
  return new Set(
    descendantsOf({ node: source })
      .filter(ts.isParameter)
      .flatMap((parameter) => bindingPatternNamesOf({ name: parameter.name })),
  );
}

function rootIdentifierOf({ node }: { node: ts.Expression }): string | null {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node)) return rootIdentifierOf({ node: node.expression });
  return null;
}

function isParameterContent({ content, parameterNames }: { content: ts.Expression; parameterNames: Set<string> }): boolean {
  const rootName = rootIdentifierOf({ node: unwrappedOf({ node: content }) });
  return rootName !== null && parameterNames.has(rootName);
}

function textPartValueOf({ part }: { part: ts.ObjectLiteralExpression }): ts.Expression | null {
  const textProperty = part.properties.find(
    (property): property is ts.PropertyAssignment => ts.isPropertyAssignment(property) && keyOf({ property }) === TEXT_PART_PROPERTY,
  );
  return textProperty === undefined ? null : unwrappedOf({ node: textProperty.initializer });
}

function isParameterContentOf({ content, parameterNames }: { content: ts.Expression; parameterNames: Set<string> }): boolean {
  const expression = unwrappedOf({ node: content });
  if (!ts.isArrayLiteralExpression(expression)) return isParameterContent({ content: expression, parameterNames });
  if (!expression.elements.every((element) => ts.isObjectLiteralExpression(element))) return false;
  const textValues = expression.elements
    .filter(ts.isObjectLiteralExpression)
    .map((part) => textPartValueOf({ part }))
    .filter((value): value is ts.Expression => value !== null);
  return textValues.length > 0 && textValues.every((value) => isParameterContent({ content: value, parameterNames }));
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

function isPromptStatementValid({ statement, scope }: { statement: ts.Statement; scope: PromptScope }): boolean {
  if (ts.isExportDeclaration(statement)) {
    const specifier = statement.moduleSpecifier;
    return (
      specifier === undefined ||
      statement.isTypeOnly ||
      (ts.isStringLiteral(specifier) && isPromptImportModule({ specifier: specifier.text }))
    );
  }
  if (ts.isExpressionStatement(statement) || ts.isExportAssignment(statement) || ts.isImportEqualsDeclaration(statement)) return false;
  return isPromptExportValid({ statement, scope });
}

function adapterContentViolationsOf({
  file,
  messages,
  parameterNames,
}: {
  file: string;
  messages: ts.ObjectLiteralExpression[];
  parameterNames: Set<string>;
}): Violation[] {
  return messages
    .filter((node) => hasMessageRole({ node, role: SYSTEM_MESSAGE_ROLE }) || hasMessageRole({ node, role: USER_MESSAGE_ROLE }))
    .filter((node) => {
      const content = contentOfMessage({ node });
      return content === null || !isParameterContentOf({ content, parameterNames });
    })
    .map(() => ({ file, rule: Rule.AdapterPromptContent, detail: ADAPTER_CONTENT_DETAIL }));
}

const TYPES_FOLDER_PATTERN = /(^|\/)(src|scripts|e2e|test-support)\/(adapters\/)?types\//;
const TYPES_FILE_SUFFIX = '.types.ts';
const PORT_FILE_SUFFIX = '-port.ts';
const DECLARATION_FILE_SUFFIX = '.d.ts';
const TYPE_LOCATION_DETAIL = 'data types live only in the types folder of a source root';
const TYPE_RUNTIME_DETAIL = 'src/types exports a value that is not a type';
const TYPE_DECLARATION_DETAIL = 'exported type outside src/types and the port files';

export function typeFileViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (TEST_PATTERN.test(file)) return [];
  const exportedStatements = sourceOf({ file, text }).statements.filter((statement) => isExportedStatement({ statement }));
  const isTypesFolder = TYPES_FOLDER_PATTERN.test(file);
  const locationViolations =
    file.endsWith(TYPES_FILE_SUFFIX) && !isTypesFolder ? [{ file, rule: Rule.TypeFile, detail: TYPE_LOCATION_DETAIL }] : [];
  const runtimeViolations = isTypesFolder
    ? exportedStatements
        .filter((statement) => !isTypeDeclaration({ statement }))
        .map(() => ({ file, rule: Rule.TypeFile, detail: TYPE_RUNTIME_DETAIL }))
    : [];
  const declarationViolations =
    isTypesFolder || isTypeOwnerFile({ file })
      ? []
      : exportedStatements
          .filter((statement) => isTypeDeclaration({ statement }))
          .map(() => ({ file, rule: Rule.TypeFile, detail: TYPE_DECLARATION_DETAIL }));
  return [...locationViolations, ...runtimeViolations, ...declarationViolations];
}

function isTypeDeclaration({ statement }: { statement: ts.Statement }): boolean {
  return ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement);
}

function isTypeOwnerFile({ file }: { file: string }): boolean {
  return file.endsWith(TYPES_FILE_SUFFIX) || file.endsWith(PORT_FILE_SUFFIX) || file.endsWith(DECLARATION_FILE_SUFFIX);
}

const DUPLICATE_TYPE_NAME_DETAIL = 'type name also exported from another file of the same package; keep one declaration and import it';

function typeNameKeyOf({ file, name }: { file: string; name: string }): string {
  return `${packageDirOf({ file })}:${name}`;
}

export function duplicatedTypeNameKeysOf({ sources }: { sources: { file: string; text: string }[] }): string[] {
  const declarations = sources.flatMap(({ file, text }) =>
    namesMatchedBy({ text, pattern: EXPORTED_TYPE_NAME_PATTERN }).map((name) => ({ file, key: typeNameKeyOf({ file, name }) })),
  );
  return declarations
    .filter(({ file, key }) => declarations.some((other) => other.key === key && other.file !== file))
    .map(({ key }) => key);
}

export function duplicateTypeNameViolationsOf({
  file,
  text,
  duplicatedKeys,
}: {
  file: string;
  text: string;
  duplicatedKeys: string[];
}): Violation[] {
  return namesMatchedBy({ text, pattern: EXPORTED_TYPE_NAME_PATTERN })
    .filter((name) => duplicatedKeys.includes(typeNameKeyOf({ file, name })))
    .map(() => ({ file, rule: Rule.DuplicateTypeName, detail: DUPLICATE_TYPE_NAME_DETAIL }));
}

const RECORD_TYPE_NAME = 'Record';
const LOCAL_TYPE_DETAIL = 'data type declared outside a types folder; move it to a types file';

export function localTypeFileViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (TEST_PATTERN.test(file) || TYPES_FOLDER_PATTERN.test(file) || isTypeOwnerFile({ file })) return [];
  return sourceOf({ file, text })
    .statements.filter((statement) => !isExportedStatement({ statement }) && isLocalDataTypeDeclaration({ statement }))
    .map(() => ({ file, rule: Rule.LocalTypeFile, detail: LOCAL_TYPE_DETAIL }));
}

function isLocalDataTypeDeclaration({ statement }: { statement: ts.Statement }): boolean {
  if (ts.isInterfaceDeclaration(statement)) return true;
  return ts.isTypeAliasDeclaration(statement) && isObjectShapeOf({ node: statement.type });
}

function isObjectShapeOf({ node }: { node: ts.TypeNode }): boolean {
  if (ts.isTypeLiteralNode(node)) return true;
  if (ts.isTypeReferenceNode(node)) return ts.isIdentifier(node.typeName) && node.typeName.text === RECORD_TYPE_NAME;
  if (ts.isParenthesizedTypeNode(node)) return isObjectShapeOf({ node: node.type });
  if (ts.isUnionTypeNode(node) || ts.isIntersectionTypeNode(node)) return node.types.some((member) => isObjectShapeOf({ node: member }));
  return false;
}

const RESPONSE_CODE_RANGE_MINIMUM = 100;
const RESPONSE_CODE_RANGE_MAXIMUM = 599;
const HTTP_STATUS_NAME_PATTERN = /STATUS|HTTP_/;
const HTTP_STATUS_CONSTANTS_FILE = 'libs/core/src/constants.ts';
const HTTP_STATUS_CONSTANT_DETAIL = 'HTTP status code declared as a local constant; use the one defined in libs/core/src/constants.ts';

export function httpStatusConstantViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (file === HTTP_STATUS_CONSTANTS_FILE) return [];
  return sourceOf({ file, text })
    .statements.filter((statement) => ts.isVariableStatement(statement) && isHttpStatusConstantDeclaration({ statement }))
    .map(() => ({ file, rule: Rule.HttpStatusConstant, detail: HTTP_STATUS_CONSTANT_DETAIL }));
}

function isHttpStatusConstantDeclaration({ statement }: { statement: ts.VariableStatement }): boolean {
  if (!(statement.declarationList.flags & ts.NodeFlags.Const)) return false;
  return statement.declarationList.declarations.some((declaration) => isHttpStatusValueOf({ declaration }));
}

function isHttpStatusValueOf({ declaration }: { declaration: ts.VariableDeclaration }): boolean {
  const { name, initializer } = declaration;
  if (!ts.isIdentifier(name) || !initializer || !ts.isNumericLiteral(initializer)) return false;
  const value = Number(initializer.text);
  return HTTP_STATUS_NAME_PATTERN.test(name.text) && value >= RESPONSE_CODE_RANGE_MINIMUM && value <= RESPONSE_CODE_RANGE_MAXIMUM;
}

function isLiteralText({ node }: { node: ts.Node }): boolean {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) return true;
  if (!ts.isBinaryExpression(node) || node.operatorToken.kind !== ts.SyntaxKind.PlusToken) return false;
  return isLiteralText({ node: node.left }) || isLiteralText({ node: node.right });
}

function isRegistrationCall({ node }: { node: ts.Node }): boolean {
  return (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    REGISTRATION_METHOD_NAMES.includes(node.expression.name.text)
  );
}

function literalDescriptionViolationsOf({ file, nodes }: { file: string; nodes: ts.Node[] }): Violation[] {
  return nodes
    .filter((node): node is ts.CallExpression => isRegistrationCall({ node }))
    .flatMap((call) => call.arguments.filter(ts.isObjectLiteralExpression))
    .flatMap((options) => options.properties)
    .filter(
      (property) =>
        ts.isPropertyAssignment(property) &&
        property.name.getText() === DESCRIPTION_PROPERTY &&
        isLiteralText({ node: property.initializer }),
    )
    .map(() => ({ file, rule: Rule.PromptFile, detail: DESCRIPTION_DETAIL }));
}

export function promptFileViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (TEST_PATTERN.test(file)) return [];
  const source = sourceOf({ file, text });
  const nodes = descendantsOf({ node: source });
  const promptNames = promptNamesOf({ source });
  const scope = promptScopeOf({ source });
  const isMisplacedPrompt = isPromptFile({ file }) !== PROMPTS_FOLDER_PATTERN.test(file);
  const locationViolations = isMisplacedPrompt ? [{ file, rule: Rule.PromptFile, detail: PROMPT_LOCATION_DETAIL }] : [];
  const xmlViolations = isPromptFile({ file })
    ? []
    : nodes
        .filter(
          (node) =>
            ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) &&
              PROMPT_XML_TAG_PATTERN.test(node.getText())) ||
            isConcatenatedXmlTag({ node }),
        )
        .map(() => ({ file, rule: Rule.PromptFile, detail: PROMPT_XML_DETAIL }));
  const descriptionViolations = literalDescriptionViolationsOf({ file, nodes });
  const messages = nodes.filter((node): node is ts.ObjectLiteralExpression => ts.isObjectLiteralExpression(node));
  const systemViolations = ADAPTERS_IN_PATH_PATTERN.test(file)
    ? adapterContentViolationsOf({ file, messages, parameterNames: parameterNamesOf({ source }) })
    : messages
        .filter((node) => isSystemMessage({ node }))
        .filter((node) => {
          const content = contentOfMessage({ node });
          return content === null || !isPromptContent({ content, promptNames });
        })
        .map(() => ({ file, rule: Rule.PromptFile, detail: SYSTEM_CONTENT_DETAIL }));
  if (!isPromptFile({ file })) return [...locationViolations, ...xmlViolations, ...systemViolations, ...descriptionViolations];
  const importViolations = source.statements
    .filter(ts.isImportDeclaration)
    .filter((declaration) => !isPromptImportValid({ declaration }))
    .map(() => ({ file, rule: Rule.PromptFile, detail: PROMPT_IMPORT_DETAIL }));
  const statementViolations = source.statements
    .filter((statement) => !isPromptStatementValid({ statement, scope }))
    .map(() => ({ file, rule: Rule.PromptFile, detail: PROMPT_EXPORT_DETAIL }));
  const loadViolations = nodes
    .filter((node) => isDynamicLoad({ node }))
    .map(() => ({ file, rule: Rule.PromptFile, detail: PROMPT_IMPORT_DETAIL }));
  return [...locationViolations, ...systemViolations, ...importViolations, ...statementViolations, ...loadViolations];
}

function isPromptFile({ file }: { file: string }): boolean {
  return file.endsWith(PROMPT_FILE_SUFFIX);
}

const LOCALE_MODULE = 'libs/core/src/locale.ts';
const BROWSER_LOCALE_PATTERN = /^[a-z]{2,3}-[A-Z]{2}$/;
const IANA_ZONE_PATTERN = /^[A-Z][a-z]+\/[A-Z][A-Za-z_]+$/;
const LOCALE_METHOD_NAMES: string[] = Object.values(LocaleMethod);

function isLocaleScope({ file }: { file: string }): boolean {
  return file !== LOCALE_MODULE && !TEST_PATTERN.test(file);
}

function isLocaleLiteral({ value }: { value: string }): boolean {
  return value === DEFAULT_TIME_ZONE || BROWSER_LOCALE_PATTERN.test(value) || IANA_ZONE_PATTERN.test(value);
}

function localeArgumentIndexOf({ methodName }: { methodName: string }): number {
  return methodName === LocaleMethod.LocaleCompare ? 1 : 0;
}

function localeCallDetailsOf({ node, sourceFile }: { node: ts.CallExpression | ts.NewExpression; sourceFile: ts.SourceFile }): string[] {
  const args = node.arguments === undefined ? [] : node.arguments;
  const callee = node.expression;
  if (ts.isPropertyAccessExpression(callee) && LOCALE_METHOD_NAMES.includes(callee.name.text)) {
    const argument = args[localeArgumentIndexOf({ methodName: callee.name.text })];
    if (argument === undefined) return [callee.name.text];
    return ts.isStringLiteral(argument) ? [argument.text] : [];
  }
  const isIntlCall = ts.isPropertyAccessExpression(callee) && callee.expression.getText(sourceFile) === 'Intl';
  return isIntlCall && args.length === 0 ? [callee.getText(sourceFile)] : [];
}

function localeDetailsOf({ node, sourceFile }: { node: ts.Node; sourceFile: ts.SourceFile }): string[] {
  if (ts.isStringLiteral(node)) return isLocaleLiteral({ value: node.text }) ? [node.text] : [];
  if (ts.isCallExpression(node) || ts.isNewExpression(node)) return localeCallDetailsOf({ node, sourceFile });
  return [];
}

const CLI_SOURCE_PREFIX = 'tools/cli/src/';
const PROSE_PATTERN = /[A-Za-z]+ [A-Za-z]+/;
const MARKUP_PATTERN = /^\s*<[?!A-Za-z]/;

function isUserTextScope({ file }: { file: string }): boolean {
  return file.startsWith(CLI_SOURCE_PREFIX) && !TEST_PATTERN.test(file);
}

function isProseLiteral({ value }: { value: string }): boolean {
  return PROSE_PATTERN.test(value) && !MARKUP_PATTERN.test(value) && databaseStatementDetailsOf({ value }).length === 0;
}

function literalTextOf({ node }: { node: ts.Node }): string | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) return node.text;
  return null;
}

export function userTextViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!isUserTextScope({ file })) return [];
  const details: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isTypeNode(node)) return;
    const literal = literalTextOf({ node });
    if (literal !== null && isProseLiteral({ value: literal })) details.push(literal);
    ts.forEachChild(node, visit);
  };
  visit(sourceOf({ file, text }));
  return details.map((detail) => ({ file, rule: Rule.UserText, detail }));
}

export function localeViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!isLocaleScope({ file })) return [];
  const sourceFile = sourceOf({ file, text });
  const details: string[] = [];
  const visit = (node: ts.Node): void => {
    details.push(...localeDetailsOf({ node, sourceFile }));
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return details.map((detail) => ({ file, rule: Rule.Locale, detail }));
}

const TEST_SUPPORT_SPECIFIER = '@akasha/core/test-support';
const FAKE_MODULE_PATTERN = /(^|\/)fake-[^/]+\.ts$/;
const FAKE_FACTORY_PATTERN = /^export function (?:fake|memory)\w*\(.*\)\s*:\s*(\w+)/gm;
const HTTP_DOUBLE_PATTERN = /\b(?:new Response\(|Response\.json\()/;
const EXPORTED_PORT_RETURN_PATTERN = /^export (?:async )?function \w+\(.*\)\s*:\s*(\w+)|^export class \w+ implements (\w+)/gm;
const EXPORTED_TYPE_NAME_PATTERN = /^export (?:type|interface) (\w+)/gm;
const NO_CONTRACT_SUITE_DETAIL = 'no contract suite';

function exportedTypeNamesOf({ text }: { text: string }): string[] {
  return [...text.matchAll(EXPORTED_TYPE_NAME_PATTERN)].map((match) => match.at(1)).filter((name): name is string => name !== undefined);
}

function exportsPortOf({ text, portTypeNames }: { text: string; portTypeNames: string[] }): boolean {
  return [...text.matchAll(EXPORTED_PORT_RETURN_PATTERN)].some((match) =>
    match.slice(1).some((portType) => portType !== undefined && portTypeNames.includes(portType)),
  );
}

function isContractCandidate({ file, text, portTypeNames }: { file: string; text: string; portTypeNames: string[] }): boolean {
  if (FAKE_MODULE_PATTERN.test(file)) return exportsPortOf({ text, portTypeNames }) && !HTTP_DOUBLE_PATTERN.test(text);
  return [...text.matchAll(FAKE_FACTORY_PATTERN)].some((match) => {
    const returnType = match.at(1);
    return returnType !== undefined && portTypeNames.includes(returnType);
  });
}

const CONTRACT_RUNNER_PATTERN = /(\.contract|-contract)\.test\.ts$/;
const CONTRACT_SUITE_PATTERN = /test\/contract\/[^/]+-contract\.ts$/;

function isContractSuiteFile({ file }: { file: string }): boolean {
  return CONTRACT_RUNNER_PATTERN.test(file) || CONTRACT_SUITE_PATTERN.test(file);
}

export function contractSuiteViolationsOf({
  sources,
  portTypeNames,
}: {
  sources: { file: string; text: string }[];
  portTypeNames: string[];
}): Violation[] {
  const contractTexts = sources.filter(({ file }) => isContractSuiteFile({ file })).map(({ text }) => text);
  return sources
    .filter(({ file, text }) => isContractCandidate({ file, text, portTypeNames }))
    .filter(({ file }) => !TYPES_FOLDER_PATTERN.test(file))
    .filter(({ file }) => !contractTexts.some((text) => text.includes(`/${basenameOf({ file })}'`)))
    .map(({ file }) => ({ file, rule: Rule.ContractSuite, detail: NO_CONTRACT_SUITE_DETAIL }));
}

function basenameOf({ file }: { file: string }): string {
  return file.replace(/^.*\//, '').replace(/\.ts$/, '');
}

export function testSupportViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (TEST_PATTERN.test(file)) return [];
  return moduleSpecifiersOf({ file, text })
    .filter((specifier) => specifier === TEST_SUPPORT_SPECIFIER)
    .map((detail) => ({ file, rule: Rule.TestSupport, detail }));
}

const TEST_IMPORT_PATTERN = /(^|\/)test\/|\.test-support$/;
const TEST_TOOLING_FILE_PATTERN = /(^|\/)test-support\/|\.test-support\.ts$|(^|\/)vitest\.config\.ts$/;

export function productionTestImportViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (TEST_ROOT_PATTERN.test(file) || TEST_TOOLING_FILE_PATTERN.test(file)) return [];
  return moduleSpecifiersOf({ file, text })
    .filter((specifier) => TEST_IMPORT_PATTERN.test(specifier))
    .map((specifier) => ({ file, rule: Rule.ProductionTestImport, detail: specifier }));
}

export async function checkRepository({ root, fileSystem }: { root: string; fileSystem: FileSystem }): Promise<Report> {
  const manifests = await packageManifestsOf({ root, fileSystem });
  const packageDirs = packageDirsOf({ manifests });
  const runtimeAllowed = await runtimeAllowListOf({ root, fileSystem });
  const sourceFiles = [
    ...(await sourceFilesOf({ root, fileSystem })),
    ...(await wranglerConfigsOf({ root, fileSystem })),
    ...(await vitestConfigsOf({ root, fileSystem })),
    ...(await runtimeManifestsOf({ root, fileSystem })),
  ];
  const sources = await Promise.all(
    sourceFiles.map(async (file) => ({ file, text: await textOf({ fileSystem, path: join(root, file) }) })),
  );
  const portNames = portNamesOf({ sources });
  const duplicatedTypeKeys = duplicatedTypeNameKeysOf({ sources: sources.filter(({ file }) => SOURCE_PATTERN.test(file)) });
  const domainPortNames = domainPortNamesOf({ sources });
  const portTypeNames = sources.filter(({ file }) => file.startsWith('libs/')).flatMap(({ text }) => exportedTypeNamesOf({ text }));
  const systemNames = portSystemNamesOf({ sources });
  const constantNames = constantNamesOf({ sources: sources.filter(({ file }) => SOURCE_PATTERN.test(file) && !TEST_PATTERN.test(file)) });
  const compositionRoots = compositionRootsOf({
    manifests,
    wranglerConfigs: sources.filter(({ file }) => isWranglerConfig({ file })),
    sourceFiles: sources.filter(({ file }) => SOURCE_PATTERN.test(file) && !TEST_PATTERN.test(file)),
  });
  const workerEntries = sources.filter(({ file }) => isWranglerConfig({ file })).flatMap(wranglerEntriesOf);
  const packageEntries = manifests.flatMap(packageEntryFilesOf);
  const barrelOrigins = barrelOriginsOf({ sources, manifests });
  const durableObjectClassNames = durableObjectClassNamesOf({
    wranglerConfigs: sources.filter(({ file }) => isWranglerConfig({ file })),
  });
  const adapterDirectories = adapterDirectoriesOf({ manifests });
  const typesSpecifiers = typesSpecifiersOf({ manifests });
  const siblingHelpers = siblingHelperNamesOf({ sources, domainPortNames });
  const violations = [
    ...helperImportViolationsOf({ sources, domainPortNames }),
    ...sources
      .filter(({ file }) => SOURCE_PATTERN.test(file))
      .flatMap(({ file, text }) => [
        ...vendorVocabularyViolationsOf({ file, text }),
        ...localToolVocabularyViolationsOf({ file, text }),
        ...adapterDependencyViolationsOf({ file, text, constantNames }),
        ...adapterPackageBodyViolationsOf({ file, text, constantNames, adapterDirectories }),
        ...adapterClassificationViolationsOf({ file, text }),
        ...adapterContractImportViolationsOf({ file, text, constantNames }),
        ...adapterCoreImportViolationsOf({ file, text, constantNames }),
      ]),
    ...sources.flatMap(({ file, text }) => [
      ...hostViolationsOf({ file, text }),
      ...vendorHostViolationsOf({ file, text, adapterDirectories }),
      ...manifestViolationsOf({ file, text, allowed: runtimeAllowed }),
    ]),
    ...manifests.flatMap(({ file, text }) => packageRoleViolationsOf({ file, text })),
    ...contractSuiteViolationsOf({ sources, portTypeNames }),
    ...sources
      .filter(({ file }) => SOURCE_PATTERN.test(file))
      .flatMap(({ file, text }) =>
        typeScriptViolationsOf({
          file,
          text,
          packageDirs,
          runtimeAllowed,
          portNames,
          duplicatedTypeKeys,
          systemNames,
          adapterDirectories,
          domainPortNames,
          constantNames,
          siblingHelpers,
          compositionRoots,
          durableObjectClassNames,
          workerEntries,
          typesSpecifiers,
          packageEntries,
        }),
      ),
    ...sources
      .filter(({ file }) => SOURCE_PATTERN.test(file))
      .flatMap(({ file, text }) =>
        adapterBarrelImportViolationsOf({ file, text, origins: barrelOrigins, compositionRoots, packageEntries }),
      ),
    ...hostRegistryViolationsOf({ hosts: REGISTERED_PROCESSOR_HOSTS }),
  ];
  const allowList = JSON.parse(await textOf({ fileSystem, path: join(root, 'tools/architecture/allow-list.json') })) as AllowEntry[];
  const allowed = new Set(allowList.map(allowKeyOf));
  const found = new Set(violations.map(allowKeyOf));
  const remaining = violations.filter((violation) => !allowed.has(allowKeyOf(violation)));
  const ratchet = JSON.parse(await textOf({ fileSystem, path: join(root, RATCHET_PATH) })) as RatchetEntry[];
  const actual = remaining.reduce(
    (counts, violation) => counts.set(ratchetKeyOf(violation), countOf({ counts, key: ratchetKeyOf(violation) }) + 1),
    new Map<string, number>(),
  );
  const limits = new Map(ratchet.map((entry) => [ratchetKeyOf(entry), entry.count]));
  const overflowingKeys = new Set([...actual.keys()].filter((key) => countOf({ counts: actual, key }) > countOf({ counts: limits, key })));
  return {
    unallowed: remaining.filter((violation) => overflowingKeys.has(ratchetKeyOf(violation))),
    staleEntries: allowList.filter((entry) => !found.has(allowKeyOf(entry))),
    ratchetStale: ratchet.filter((entry) => countOf({ counts: actual, key: ratchetKeyOf(entry) }) < entry.count),
  };
}

function typeScriptViolationsOf({
  file,
  text,
  packageDirs,
  runtimeAllowed,
  portNames,
  duplicatedTypeKeys,
  systemNames,
  adapterDirectories,
  domainPortNames,
  constantNames,
  siblingHelpers,
  compositionRoots,
  durableObjectClassNames,
  workerEntries,
  typesSpecifiers,
  packageEntries,
}: {
  file: string;
  text: string;
  packageDirs: Record<string, string>;
  runtimeAllowed: string[];
  portNames: string[];
  duplicatedTypeKeys: string[];
  systemNames: string[];
  adapterDirectories: string[];
  domainPortNames: string[];
  constantNames: string[];
  siblingHelpers: Map<string, string[]>;
  durableObjectClassNames: string[];
  compositionRoots: string[];
  workerEntries: string[];
  typesSpecifiers: string[];
  packageEntries: string[];
}): Violation[] {
  const siblingHelperNames = helperNamesForFile({ file, siblingHelpers });
  return [
    ...importViolationsOf({ file, text, packageDirs, adapterDirectories }),
    ...deepImportViolationsOf({ file, text, compositionRoots, typesSpecifiers }),
    ...forbiddenApiViolationsOf({ file, text, adapterDirectories, compositionRoots }),
    ...systemDefaultViolationsOf({ file, text, systemNames, adapterDirectories, compositionRoots }),
    ...sqlNowViolationsOf({ file, text }),
    ...databaseAccessViolationsOf({ file, text, adapterDirectories, compositionRoots }),
    ...adapterTransitionViolationsOf({ file, text }),
    ...adapterPolicyViolationsOf({ file, text }),
    ...noSqlInCoreViolationsOf({ file, text }),
    ...networkViolationsOf({ file, text, adapterDirectories }),
    ...processorImportViolationsOf({ file, text, adapterDirectories, compositionRoots }),
    ...adapterFolderImportViolationsOf({ file, text, compositionRoots, packageEntries }),
    ...infraRoleViolationsOf({ file, text, compositionRoots, durableObjectClassNames }),
    ...toolingInfraViolationsOf({ file, text }),
    ...durableObjectNeutralityViolationsOf({ file, text, compositionRoots, durableObjectClassNames }),
    ...cloudflareImportViolationsOf({ file, text }),
    ...adapterPackageImportViolationsOf({ file, text, packageDirs, adapterDirectories, compositionRoots }),
    ...adapterImportDirectionViolationsOf({ file, text, compositionRoots }),
    ...adapterFileViolationsOf({ file, text, adapterDirectories, constantNames, siblingHelperNames, packageEntries }),
    ...adapterPortViolationsOf({ file, text, domainPortNames, adapterDirectories, siblingHelperNames }),
    ...adapterPlacementViolationsOf({ file }),
    ...vendorNameViolationsOf({ file, text, compositionRoots }),
    ...runtimeDependencyViolationsOf({ file, text, allowed: runtimeAllowed }),
    ...castViolationsOf({ file, text }),
    ...fallbackViolationsOf({ file, text }),
    ...patchViolationsOf({ file, text }),
    ...graphEdgeReadViolationsOf({ file, text }),
    ...handoffAttachmentIsolationViolationsOf({ file, text }),
    ...mcpSdkIsolationViolationsOf({ file, text }),
    ...environmentViolationsOf({ file, text, adapterDirectories, compositionRoots }),
    ...portShadowViolationsOf({ file, text, portNames }),
    ...rootContentViolationsOf({ file, text, compositionRoots }),
    ...rootReexportViolationsOf({ file, text, compositionRoots, durableObjectClassNames }),
    ...workerEntryLogicViolationsOf({ file, text, workerEntries }),
    ...promptFileViolationsOf({ file, text }),
    ...typeFileViolationsOf({ file, text }),
    ...localTypeFileViolationsOf({ file, text }),
    ...httpStatusConstantViolationsOf({ file, text }),
    ...duplicateTypeNameViolationsOf({ file, text, duplicatedKeys: duplicatedTypeKeys }),
    ...localeViolationsOf({ file, text }),
    ...statementImportViolationsOf({ file, text }),
    ...userTextViolationsOf({ file, text }),
    ...testSupportViolationsOf({ file, text }),
    ...productionTestImportViolationsOf({ file, text }),
  ];
}

const MCP_SDK_PACKAGE_PREFIX = '@modelcontextprotocol/';
const MCP_SDK_SERVER_DIRECTORY = 'apps/server/src/';
const MCP_SDK_ADAPTER_DIRECTORY = 'apps/server/src/adapters/mcp/';
const MCP_SDK_DETAIL = 'the MCP SDK stays in the mcp adapter: import the port from the tool, prompt or resource module instead';

export function mcpSdkIsolationViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (TEST_PATTERN.test(file) || !file.startsWith(MCP_SDK_SERVER_DIRECTORY) || file.startsWith(MCP_SDK_ADAPTER_DIRECTORY)) return [];
  return moduleSpecifiersOf({ file, text })
    .filter((specifier) => specifier.startsWith(MCP_SDK_PACKAGE_PREFIX))
    .map((specifier) => ({ file, rule: Rule.McpSdkIsolation, detail: `${specifier}: ${MCP_SDK_DETAIL}` }));
}

const HANDOFF_ATTACHMENT_FILE_PATTERN = /(^|\/)handoff-attachment[^/]*\.ts$/;
const HANDOFF_ATTACHMENT_SPECIFIER_PATTERN = /handoff-attachment/;
const MEMORY_FILE_PATTERN = /(^|\/)(search|person|timeline|brief|neighbors|path|edge|enrich|export|lexical|vector|embedding)[^/]*\.ts$/;
const MEMORY_SPECIFIER_PATTERN = /(search|person|timeline|brief|neighbors|edge|enrich|export|lexical|vector|embedding|intake)/;
const HANDOFF_ATTACHMENT_ISOLATION_DETAIL = 'handoff attachments stay apart from memory: import the handoff attachment port instead';

export function handoffAttachmentIsolationViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (TEST_PATTERN.test(file)) return [];
  const specifiers = moduleSpecifiersOf({ file, text });
  if (MEMORY_FILE_PATTERN.test(file)) {
    return specifiers
      .filter((specifier) => HANDOFF_ATTACHMENT_SPECIFIER_PATTERN.test(specifier))
      .map((specifier) => ({
        file,
        rule: Rule.HandoffAttachmentIsolation,
        detail: `${specifier}: ${HANDOFF_ATTACHMENT_ISOLATION_DETAIL}`,
      }));
  }
  if (HANDOFF_ATTACHMENT_FILE_PATTERN.test(file)) {
    return specifiers
      .filter((specifier) => MEMORY_SPECIFIER_PATTERN.test(specifier))
      .map((specifier) => ({
        file,
        rule: Rule.HandoffAttachmentIsolation,
        detail: `${specifier}: ${HANDOFF_ATTACHMENT_ISOLATION_DETAIL}`,
      }));
  }
  return [];
}

const SERVICE_VENDOR_VOCABULARY: string[] = [
  'd1',
  'r2',
  'kv',
  'workers-ai',
  'durable-object',
  'openrouter',
  'typesafe',
  'jev',
  'cloudflare',
  '@modelcontextprotocol',
  'mcpserver',
  'simplewebauthn',
];
const LOCAL_TOOL_VOCABULARY: string[] = ['docker', 'ffmpeg', 'magick', 'imagemagick', 'poppler', 'wrangler'];
const SERVICE_VENDOR_TERMS: string[] = SERVICE_VENDOR_VOCABULARY.map((term) => normalizedNameOf({ text: term }));
const LOCAL_TOOL_TERMS: string[] = LOCAL_TOOL_VOCABULARY.map((term) => normalizedNameOf({ text: term }));
const VENDOR_VOCABULARY_SYMBOLS: { file: string; symbols: string[] }[] = [];
const CAMEL_BOUNDARY_PATTERN = /([a-z0-9])([A-Z])/g;
const NON_WORD_PATTERN = /[^A-Za-z0-9]+/;
const ARCHITECTURE_DIRECTORY_PREFIX = 'tools/architecture/';
const VENDOR_VOCABULARY_DETAIL = 'vendor vocabulary outside an adapters folder';
const CONSTANTS_MODULE_PATTERN = /(^|\/)constants(\.ts)?$/;
const CLASSIFICATION_PATTERN_NAME = /_PATTERN$/;
const PATTERN_TEST_METHOD = 'test';
const CLASSIFIED_ERROR_NAME = /^(Transient\w*|QuotaExhausted|\w*Gone)Error$/;
const ADAPTER_CLASSIFICATION_DETAIL = 'adapter classifies a failure: return the raw status or message and let the caller classify it';
const CONTRACT_MODULE_PATTERN = /(^|\/)(constants|enums)(\.ts)?$|-port(\.ts)?$/;
const ADAPTER_CONTRACT_IMPORT_DETAIL =
  'adapter imports an enum, constant or error from a module that is not a port, constants or enums module';
const CORE_PACKAGE_SPECIFIER = '@akasha/core';
const ADAPTER_CORE_IMPORT_DETAIL = 'adapter imports a function of the core at runtime: import types, constants and errors only';
const ADAPTER_DEPENDENCY_DETAIL = 'adapter imports a use case or service at runtime: import types and constants only';

function wordsOf({ text }: { text: string }): string[] {
  return text
    .replace(CAMEL_BOUNDARY_PATTERN, '$1 $2')
    .split(NON_WORD_PATTERN)
    .filter((word) => word !== '')
    .map((word) => word.toLowerCase());
}

function isVendorVocabularyName({ name, terms }: { name: string; terms: string[] }): boolean {
  const words = wordsOf({ text: name });
  const joinedRuns = words.flatMap((_, start) => words.slice(start).map((__, length) => words.slice(start, start + length + 1).join('')));
  return joinedRuns.some((run) => terms.includes(run));
}

function importedNamesOf({ clause }: { clause: ts.ImportClause | undefined }): string[] {
  if (clause === undefined) return [];
  const defaultName = clause.name === undefined ? [] : [clause.name.text];
  const bindings = clause.namedBindings;
  if (bindings === undefined) return defaultName;
  if (ts.isNamespaceImport(bindings)) return [...defaultName, bindings.name.text];
  return [...defaultName, ...bindings.elements.map((element) => element.name.text)];
}

function exportedNamesOf({ clause }: { clause: ts.NamedExportBindings | undefined }): string[] {
  if (clause === undefined) return [];
  if (ts.isNamespaceExport(clause)) return [clause.name.text];
  return clause.elements.map((element) => element.name.text);
}

function declaredNamesOf({ statement }: { statement: ts.Statement }): string[] {
  if (ts.isVariableStatement(statement) && isExportedNode({ node: statement })) {
    return statement.declarationList.declarations.flatMap((declaration) =>
      ts.isIdentifier(declaration.name) ? [declaration.name.text] : [],
    );
  }
  const isNamedDeclaration =
    ts.isFunctionDeclaration(statement) ||
    ts.isClassDeclaration(statement) ||
    ts.isInterfaceDeclaration(statement) ||
    ts.isTypeAliasDeclaration(statement) ||
    ts.isEnumDeclaration(statement);
  if (!isNamedDeclaration || !isExportedNode({ node: statement }) || statement.name === undefined) return [];
  return [statement.name.text];
}

function constantValuesOf({ statement }: { statement: ts.Statement }): string[] {
  if (!ts.isVariableStatement(statement) || !isExportedNode({ node: statement })) return [];
  return statement.declarationList.declarations.flatMap((declaration) =>
    declaration.initializer !== undefined && ts.isStringLiteral(declaration.initializer) ? [declaration.initializer.text] : [],
  );
}

function namesOfStatement({ statement }: { statement: ts.Statement }): string[] {
  if (ts.isImportDeclaration(statement))
    return [...importedNamesOf({ clause: statement.importClause }), ...moduleTextOf({ node: statement.moduleSpecifier })];
  if (ts.isExportDeclaration(statement))
    return [...exportedNamesOf({ clause: statement.exportClause }), ...moduleTextOf({ node: statement.moduleSpecifier })];
  return declaredNamesOf({ statement });
}

function moduleTextOf({ node }: { node: ts.Expression | undefined }): string[] {
  if (node === undefined || !ts.isStringLiteral(node)) return [];
  return [node.text];
}

function isVendorVocabularyExemptFile({ file }: { file: string }): boolean {
  return ADAPTERS_IN_PATH_PATTERN.test(file);
}

function isListedVendorSymbol({ file, name }: { file: string; name: string }): boolean {
  return VENDOR_VOCABULARY_SYMBOLS.some((entry) => entry.file === file && entry.symbols.includes(name));
}

export function vendorVocabularyViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (file.startsWith(ARCHITECTURE_DIRECTORY_PREFIX) || isVendorVocabularyExemptFile({ file })) return [];
  const constantValues = CONSTANTS_MODULE_PATTERN.test(file)
    ? sourceOf({ file, text }).statements.flatMap((statement) => constantValuesOf({ statement }))
    : [];
  const names = [
    ...pathNamesOf({ file }),
    ...sourceOf({ file, text }).statements.flatMap((statement) => namesOfStatement({ statement })),
    ...constantValues,
  ];
  const terms = TEST_ROOT_PATTERN.test(file) ? SERVICE_VENDOR_TERMS : [...SERVICE_VENDOR_TERMS, ...LOCAL_TOOL_TERMS];
  return names
    .filter((name) => isVendorVocabularyName({ name, terms }) && !isListedVendorSymbol({ file, name }))
    .map((name) => ({ file, rule: Rule.VendorVocabulary, detail: `${name}: ${VENDOR_VOCABULARY_DETAIL}` }));
}

const LOCAL_TOOL_VOCABULARY_DETAIL = 'local tool vocabulary outside an adapters folder or a test file';

export function localToolVocabularyViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!TEST_ROOT_PATTERN.test(file) || TEST_FILE_PATTERN.test(file) || isVendorVocabularyExemptFile({ file })) return [];
  const names = [...pathNamesOf({ file }), ...sourceOf({ file, text }).statements.flatMap((statement) => namesOfStatement({ statement }))];
  return names
    .filter((name) => isVendorVocabularyName({ name, terms: LOCAL_TOOL_TERMS }))
    .map((name) => ({ file, rule: Rule.LocalToolVocabulary, detail: `${name}: ${LOCAL_TOOL_VOCABULARY_DETAIL}` }));
}

function pathNamesOf({ file }: { file: string }): string[] {
  const segments = file.split('/');
  const fileName = basename(file, extname(file));
  const folders = segments.slice(0, -1).filter((segment, index) => !(index === 1 && segments[0] === 'libs'));
  return [...folders, fileName];
}

function isRuntimeImport({ declaration }: { declaration: ts.ImportDeclaration }): boolean {
  const clause = declaration.importClause;
  if (clause === undefined) return true;
  if (clause.isTypeOnly) return false;
  if (clause.name !== undefined) return true;
  const bindings = clause.namedBindings;
  if (bindings === undefined || ts.isNamespaceImport(bindings)) return true;
  return bindings.elements.some((element) => !element.isTypeOnly);
}

function isAllowedAdapterDependency({
  file,
  specifier,
  names,
  constantNames,
}: {
  file: string;
  specifier: string;
  names: string[];
  constantNames: string[];
}): boolean {
  if (!specifier.startsWith('.')) return true;
  if (CONSTANTS_MODULE_PATTERN.test(specifier)) return true;
  if (ADAPTERS_IN_PATH_PATTERN.test(posix.join(posix.dirname(file), specifier))) return true;
  return names.every((name) => constantNames.includes(name));
}

function runtimeNamesOf({ declaration }: { declaration: ts.ImportDeclaration }): string[] {
  const clause = declaration.importClause;
  if (clause === undefined) return [];
  const defaultName = clause.name === undefined ? [] : [clause.name.text];
  const bindings = clause.namedBindings;
  if (bindings === undefined) return defaultName;
  if (ts.isNamespaceImport(bindings)) return [...defaultName, bindings.name.text];
  return [...defaultName, ...bindings.elements.filter((element) => !element.isTypeOnly).map((element) => element.name.text)];
}

export function constantNamesOf({ sources }: { sources: { file: string; text: string }[] }): string[] {
  return sources.flatMap(({ file, text }) =>
    sourceOf({ file, text }).statements.flatMap((statement) => exportedConstantNamesOf({ statement })),
  );
}

function exportedConstantNamesOf({ statement }: { statement: ts.Statement }): string[] {
  if (!isExportedNode({ node: statement })) return [];
  if (ts.isEnumDeclaration(statement)) return [statement.name.text];
  if (ts.isClassDeclaration(statement))
    return statement.name !== undefined && statement.name.text.endsWith('Error') ? [statement.name.text] : [];
  if (!ts.isVariableStatement(statement)) return [];
  return statement.declarationList.declarations.flatMap((declaration) => {
    const isValue =
      declaration.initializer !== undefined &&
      !ts.isArrowFunction(declaration.initializer) &&
      !ts.isFunctionExpression(declaration.initializer);
    return ts.isIdentifier(declaration.name) && isValue ? [declaration.name.text] : [];
  });
}

function isErrorHandlingScope({ node }: { node: ts.Node }): boolean {
  if (ts.isCatchClause(node)) return true;
  if (!ts.isFunctionLike(node)) return false;
  return node.parameters.some(
    (parameter) =>
      parameter.type !== undefined &&
      [parameter.type, ...descendantsOf({ node: parameter.type })].some((typeNode) => typeNode.kind === ts.SyntaxKind.UnknownKeyword),
  );
}

function patternTestsOf({ scope }: { scope: ts.Node }): ts.CallExpression[] {
  return descendantsOf({ node: scope }).filter(
    (node): node is ts.CallExpression =>
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === PATTERN_TEST_METHOD &&
      ts.isIdentifier(node.expression.expression) &&
      CLASSIFICATION_PATTERN_NAME.test(node.expression.expression.text),
  );
}

export function adapterClassificationViolationsOf({ file, text }: { file: string; text: string }): Violation[] {
  if (!ADAPTERS_IN_PATH_PATTERN.test(file) || TEST_PATTERN.test(file)) return [];
  const sourceFile = sourceOf({ file, text });
  const body = sourceFile.statements.filter((statement) => !ts.isImportDeclaration(statement));
  const nodes = body.flatMap((statement) => [statement, ...descendantsOf({ node: statement })]);
  const patternUses = [...new Set(nodes.filter((node) => isErrorHandlingScope({ node })).flatMap((scope) => patternTestsOf({ scope })))];
  const classifiedErrors = nodes.filter(
    (node) => ts.isNewExpression(node) && ts.isIdentifier(node.expression) && CLASSIFIED_ERROR_NAME.test(node.expression.text),
  );
  return [...patternUses, ...classifiedErrors].map(() => ({
    file,
    rule: Rule.AdapterClassification,
    detail: ADAPTER_CLASSIFICATION_DETAIL,
  }));
}

export function adapterCoreImportViolationsOf({
  file,
  text,
  constantNames,
}: {
  file: string;
  text: string;
  constantNames: string[];
}): Violation[] {
  if (!ADAPTERS_IN_PATH_PATTERN.test(file) || TEST_PATTERN.test(file)) return [];
  return sourceOf({ file, text })
    .statements.filter(ts.isImportDeclaration)
    .filter((declaration) => isRuntimeImport({ declaration }))
    .filter((declaration) => moduleTextOf({ node: declaration.moduleSpecifier }).includes(CORE_PACKAGE_SPECIFIER))
    .flatMap((declaration) => runtimeNamesOf({ declaration }).filter((name) => !constantNames.includes(name)))
    .map((name) => ({ file, rule: Rule.AdapterCoreImport, detail: `${name}: ${ADAPTER_CORE_IMPORT_DETAIL}` }));
}

function disallowedAdapterSpecifiersOf({ file, text, constantNames }: { file: string; text: string; constantNames: string[] }): string[] {
  return sourceOf({ file, text })
    .statements.filter(ts.isImportDeclaration)
    .filter((declaration) => isRuntimeImport({ declaration }))
    .flatMap((declaration) =>
      moduleTextOf({ node: declaration.moduleSpecifier }).filter(
        (specifier) => !isAllowedAdapterDependency({ file, specifier, names: runtimeNamesOf({ declaration }), constantNames }),
      ),
    );
}

export function adapterContractImportViolationsOf({
  file,
  text,
  constantNames,
}: {
  file: string;
  text: string;
  constantNames: string[];
}): Violation[] {
  if (!ADAPTERS_IN_PATH_PATTERN.test(file) || TEST_PATTERN.test(file)) return [];
  return sourceOf({ file, text })
    .statements.filter(ts.isImportDeclaration)
    .filter((declaration) => isRuntimeImport({ declaration }))
    .flatMap((declaration) => moduleTextOf({ node: declaration.moduleSpecifier }).map((specifier) => ({ declaration, specifier })))
    .filter(({ specifier }) => specifier.startsWith('.') && !CONTRACT_MODULE_PATTERN.test(specifier))
    .filter(({ specifier }) => !ADAPTERS_IN_PATH_PATTERN.test(posix.join(posix.dirname(file), specifier)))
    .filter(({ declaration }) => runtimeNamesOf({ declaration }).every((name) => constantNames.includes(name)))
    .map(({ specifier }) => ({ file, rule: Rule.AdapterContractImport, detail: `${specifier}: ${ADAPTER_CONTRACT_IMPORT_DETAIL}` }));
}

export function adapterDependencyViolationsOf({
  file,
  text,
  constantNames,
}: {
  file: string;
  text: string;
  constantNames: string[];
}): Violation[] {
  if (!ADAPTERS_IN_PATH_PATTERN.test(file) || TEST_PATTERN.test(file)) return [];
  return disallowedAdapterSpecifiersOf({ file, text, constantNames }).map((specifier) => ({
    file,
    rule: Rule.AdapterDependency,
    detail: `${specifier}: ${ADAPTER_DEPENDENCY_DETAIL}`,
  }));
}

export function adapterPackageBodyViolationsOf({
  file,
  text,
  constantNames,
  adapterDirectories,
}: {
  file: string;
  text: string;
  constantNames: string[];
  adapterDirectories: string[];
}): Violation[] {
  if (!isInLibsAdapterPackage({ file, adapterDirectories })) return [];
  if (ADAPTERS_IN_PATH_PATTERN.test(file) || TEST_PATTERN.test(file)) return [];
  return disallowedAdapterSpecifiersOf({ file, text, constantNames })
    .filter((specifier) => !isSamePackageImport({ file, specifier, adapterDirectories }))
    .map((specifier) => ({
      file,
      rule: Rule.AdapterPackageBody,
      detail: `${specifier}: ${ADAPTER_DEPENDENCY_DETAIL}`,
    }));
}

function isSamePackageImport({
  file,
  specifier,
  adapterDirectories,
}: {
  file: string;
  specifier: string;
  adapterDirectories: string[];
}): boolean {
  if (!specifier.startsWith('.')) return false;
  const resolvedPath = posix.join(posix.dirname(file), specifier);
  return adapterDirectories.some(
    (directory) => directory.startsWith(LIBS_PREFIX) && file.startsWith(`${directory}/`) && resolvedPath.startsWith(`${directory}/`),
  );
}

function compareText({ left, right }: { left: string; right: string }): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function ratchetEntriesOf({ violations }: { violations: Violation[] }): RatchetEntry[] {
  const entriesByKey = violations.reduce((entries, violation) => {
    const key = ratchetKeyOf(violation);
    const entry = entries.get(key);
    if (entry === undefined) {
      return entries.set(key, {
        file: violation.file,
        rule: violation.rule,
        owner: ratchetOwnerOf({ file: violation.file }),
        count: 1,
      });
    }
    return entries.set(key, { ...entry, count: entry.count + 1 });
  }, new Map<string, RatchetEntry>());
  return [...entriesByKey.values()].sort(
    (left, right) => compareText({ left: left.file, right: right.file }) || compareText({ left: left.rule, right: right.rule }),
  );
}

const ADAPTER_BARREL_IMPORT_DETAIL = 'imports a name of another package adapters folder through its barrel';
const END_TO_END_FOLDER_PATTERN = /(^|\/)e2e\//;

function exportedNameOf({ statement }: { statement: ts.Statement }): string | null {
  if (ts.isEnumDeclaration(statement) || ts.isInterfaceDeclaration(statement)) return statement.name.text;
  return declaredNameOf({ statement });
}

function relativeSourceOf({
  file,
  specifier,
  sourcesByFile,
}: {
  file: string;
  specifier: string;
  sourcesByFile: Map<string, string>;
}): { file: string; text: string } | null {
  const base = posix.normalize(posix.join(posix.dirname(file), specifier));
  const candidates = [`${base}.ts`, `${base}/index.ts`].flatMap((candidate) => {
    const text = sourcesByFile.get(candidate);
    return text === undefined ? [] : [{ file: candidate, text }];
  });
  const [found] = candidates;
  return found === undefined ? null : found;
}

function relativeSpecifierOf({ statement }: { statement: ts.ExportDeclaration }): string | null {
  const { moduleSpecifier } = statement;
  if (moduleSpecifier === undefined || !ts.isStringLiteral(moduleSpecifier)) return null;
  return moduleSpecifier.text.startsWith('.') ? moduleSpecifier.text : null;
}

function exportOriginsOf({
  file,
  text,
  sourcesByFile,
  seen,
}: {
  file: string;
  text: string;
  sourcesByFile: Map<string, string>;
  seen: Set<string>;
}): Map<string, string> {
  if (seen.has(file)) return new Map();
  const nextSeen = new Set([...seen, file]);
  const statements = sourceOf({ file, text }).statements;
  const declared = statements
    .filter((statement) => isExportedStatement({ statement }))
    .flatMap((statement): [string, string][] => {
      const name = exportedNameOf({ statement });
      return name === null ? [] : [[name, file]];
    });
  const reExported = statements.filter(ts.isExportDeclaration).flatMap((statement): [string, string][] => {
    const specifier = relativeSpecifierOf({ statement });
    const target = specifier === null ? null : relativeSourceOf({ file, specifier, sourcesByFile });
    if (target === null) return [];
    const targetOrigins = exportOriginsOf({ file: target.file, text: target.text, sourcesByFile, seen: nextSeen });
    if (statement.exportClause === undefined) return [...targetOrigins.entries()];
    if (!ts.isNamedExports(statement.exportClause)) return [];
    return statement.exportClause.elements.flatMap((element): [string, string][] => {
      const origin = targetOrigins.get(element.propertyName === undefined ? element.name.text : element.propertyName.text);
      return origin === undefined ? [] : [[element.name.text, origin]];
    });
  });
  return new Map([...reExported, ...declared]);
}

export function barrelOriginsOf({
  sources,
  manifests,
}: {
  sources: { file: string; text: string }[];
  manifests: { file: string; text: string }[];
}): BarrelOrigins {
  const sourcesByFile = new Map(sources.map(({ file, text }) => [file, text]));
  return new Map(
    manifests.flatMap(({ file, text }): [string, Map<string, string>][] => {
      const barrel = `${posix.dirname(file)}/src/index.ts`;
      const barrelText = sourcesByFile.get(barrel);
      if (barrelText === undefined) return [];
      const packageName = JSON.parse(text).name as string;
      return [[packageName, exportOriginsOf({ file: barrel, text: barrelText, sourcesByFile, seen: new Set() })]];
    }),
  );
}

function isSameNameBarrelTest({ file, origin }: { file: string; origin: string }): boolean {
  return (
    TEST_PATTERN.test(file) && basename(origin).replace(TS_EXTENSION_PATTERN, '') === basename(file).replace(TEST_KIND_SUFFIX_PATTERN, '')
  );
}

function barrelAdapterNamesOf({
  file,
  statement,
  origins,
}: {
  file: string;
  statement: ts.ImportDeclaration;
  origins: BarrelOrigins;
}): string[] {
  if (!ts.isStringLiteral(statement.moduleSpecifier)) return [];
  if (statement.importClause === undefined || statement.importClause.isTypeOnly) return [];
  const bindings = statement.importClause.namedBindings;
  if (bindings === undefined || !ts.isNamedImports(bindings)) return [];
  const specifier = statement.moduleSpecifier.text;
  const exported = origins.get(specifier);
  if (exported === undefined) return [];
  return bindings.elements
    .filter((element) => !element.isTypeOnly)
    .map((element) => (element.propertyName === undefined ? element.name.text : element.propertyName.text))
    .filter((name) => {
      const origin = exported.get(name);
      if (origin === undefined) return false;
      if (!ADAPTERS_IN_PATH_PATTERN.test(origin) || topPackageOf({ file: origin }) === topPackageOf({ file })) return false;
      return !isSameNameBarrelTest({ file, origin });
    })
    .map((name) => `${specifier} ${name}`);
}

export function adapterBarrelImportViolationsOf({
  file,
  text,
  origins,
  compositionRoots,
  packageEntries = [],
}: {
  file: string;
  text: string;
  origins: BarrelOrigins;
  compositionRoots: string[];
  packageEntries?: string[];
}): Violation[] {
  if (!isWorkspaceSource({ file })) return [];
  if (compositionRoots.includes(file) || ADAPTERS_IN_PATH_PATTERN.test(file) || TEST_HELPER_PATTERN.test(file)) return [];
  if (packageEntries.includes(file) && isReExportOnly({ file, text })) return [];
  if (CONTRACT_TEST_PATTERN.test(file) || END_TO_END_FOLDER_PATTERN.test(file)) return [];
  return sourceOf({ file, text })
    .statements.filter(ts.isImportDeclaration)
    .flatMap((statement) => barrelAdapterNamesOf({ file, statement, origins }))
    .map((importedName) => ({ file, rule: Rule.AdapterBarrelImport, detail: `${importedName}: ${ADAPTER_BARREL_IMPORT_DETAIL}` }));
}
