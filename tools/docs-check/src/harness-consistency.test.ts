import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXTERNAL_PROCESSOR_DISCLOSURES } from '@akasha/processors';
import { Rule } from '../../architecture/src/rules';
import { AGENTS_DOCUMENT, GeneratedBlock, REPOSITORY_ROOT } from './constants';
import { generatedBlocksIn } from './markers';

const HARNESS_DOCUMENT = '.claude/HARNESS.md';
const PULL_REQUEST_TEMPLATE = '.github/pull_request_template.md';
const CI_WORKFLOW = '.github/workflows/verify.yml';
const CLAUDE_SETTINGS = '.claude/settings.json';
const CODEX_HOOKS = '.codex/hooks.json';
const PACKAGE_MANIFEST = 'package.json';
const PRE_COMMIT_HOOK = '.githooks/pre-commit';
const HOOKS_DIRECTORY = '.agents/hooks';
const INSTALL_HOOKS_SCRIPT = 'scripts/install-git-hooks.sh';
const ARCHITECTURE_HOOK = 'check-architecture.sh';
const GUARD_HOOKS = ['guard-secrets.sh', 'guard-git-add-all.sh', 'guard-verify-records.sh', 'guard-architecture.sh', 'guard-busy-wait.sh'];
const PRE_COMMIT_GATES = ['pnpm --filter @akasha/architecture test', 'pnpm dead-code', 'gitleaks git --staged --redact'];
const EXECUTABLE_MODE = '100755';
const MODE_LENGTH = 6;
const HOOK_SHA256 = [
  '82e607e8af3731943682051febafbb07656825a3d49aa7ec501b503c4ce25d07',
  '9cb199f5e39ea02f89cd093f4364170b2c63fcc8db9121270dea40157ced8974',
  '3a9058470ca7d0006a9732c2875815dd10b1cef10440127946aa295ad700a970',
  'f966d22a65c841f11366a542adf3496c97d52097ce1ff7179048aa877c1f10d3',
  '179351a031f5bf2ed8e95a6f31c41c98383afac448a8fa1e42329ef4627040f6',
  '34d507c0ec23dca5af09af3972724266406d216a218e999aa5647576428690ac',
  '9e3dcfdd1a266d4366a34d2b05fe9921a7684692cf38b074189526bc42deeb4b',
  '3b205a2bf669c5c6e38fd5e710ae7d6a7d095fce1fad76a389e4347476cdf8aa',
  '228a51520133b190fa0ce386d313a61c9cc7616596642cfb88f4b314635201ff',
  '0dfef475f41d49aaa647b6a9ceae81249074ce8cc669e9266250cf7a66a8d2f3',
  'fbe82aa1fce85a13f596b8effc1193d38bccae25055c83db352e659d4b7e1fa0',
  '7acfb28788038c1f8977c4f70a2c67dd52f627ab6302ee364fb26129c50f97d1',
  '27433c7eac1f9e106cb0792903cc4df3d9c5e43a04d502ca755c58c93e71f523',
  'fa6b48f9929b4d65f32a098b283d6eb0e327fcde97e148f76d1e04abfc5520eb',
];
const HARNESS_PATHS = ['.agents/**', '.githooks/**', '.claude/**', '.codex/**', 'AGENTS.md', '*.md'];
const RULE_PHRASE_PATTERN = /((?:`[a-z-]+`(?:, | and | or )?)+) rules?\b/g;
const BACKTICKED_NAME_PATTERN = /`([a-z-]+)`/g;
const PULL_REQUEST_CHECKS = [
  '- [ ] No vendor or infrastructure name in `libs/core`',
  '- [ ] No SQL in `libs/core`',
  '- [ ] Every new outbound host is registered as a processor',
];

const textOf = ({ path }: { path: string }): string => readFileSync(join(REPOSITORY_ROOT, path), 'utf8');

const capturedTextOf = ({ match }: { match: RegExpMatchArray }): string[] =>
  match.slice(1).filter((captured): captured is string => captured !== undefined);

const sha256Of = ({ path }: { path: string }): string =>
  createHash('sha256')
    .update(readFileSync(join(REPOSITORY_ROOT, path)))
    .digest('hex');

const hookScriptsOf = (): string[] =>
  [
    ...readdirSync(join(REPOSITORY_ROOT, HOOKS_DIRECTORY))
      .filter((name) => name.endsWith('.sh'))
      .map((name) => `${HOOKS_DIRECTORY}/${name}`),
    PRE_COMMIT_HOOK,
    INSTALL_HOOKS_SCRIPT,
  ].sort();

const hookEntriesOf = ({ path, event }: { path: string; event: string }): { matcher: string; command: string }[] => {
  const hooks = JSON.parse(textOf({ path })).hooks[event] as { matcher?: string; hooks: { command: string }[] }[];
  return hooks.flatMap((group) => group.hooks.map((hook) => ({ matcher: group.matcher ?? '', command: hook.command })));
};

const toolNamesOf = ({ matcher }: { matcher: string }): string[] => matcher.replace(/[\^$()]/g, '').split('|');

const ruleNamesIn = ({ text }: { text: string }): string[] =>
  [...text.matchAll(RULE_PHRASE_PATTERN)].flatMap((phraseMatch) =>
    capturedTextOf({ match: phraseMatch }).flatMap((phrase) =>
      [...phrase.matchAll(BACKTICKED_NAME_PATTERN)].flatMap((nameMatch) => capturedTextOf({ match: nameMatch })),
    ),
  );

describe('harness consistency', () => {
  it.each(Object.values(Rule))('AGENTS.md names the %s architecture rule', (rule) => {
    expect(textOf({ path: AGENTS_DOCUMENT })).toContain(`\`${rule}\``);
  });

  it.each([AGENTS_DOCUMENT, HARNESS_DOCUMENT])('%s names only architecture rules that exist', (path) => {
    const knownRules: string[] = Object.values(Rule);
    const unknownRules = ruleNamesIn({ text: textOf({ path }) }).filter((name) => !knownRules.includes(name));
    expect(unknownRules).toEqual([]);
  });

  it('AGENTS.md carries the vendor list generated from the processor registry', () => {
    expect(generatedBlocksIn({ text: textOf({ path: AGENTS_DOCUMENT }) })).toContain(GeneratedBlock.Processors);
  });

  it.each(Object.keys(EXTERNAL_PROCESSOR_DISCLOSURES))('the AGENTS.md vendor list names %s', (processor) => {
    expect(textOf({ path: AGENTS_DOCUMENT })).toContain(`**${processor}**`);
  });

  it.each([CLAUDE_SETTINGS, CODEX_HOOKS])('%s runs the architecture hook after every edit and shell command', (path) => {
    const entries = hookEntriesOf({ path, event: 'PostToolUse' }).filter(({ command }) => command.includes(ARCHITECTURE_HOOK));
    const toolNames = entries.flatMap(({ matcher }) => toolNamesOf({ matcher }));
    expect(toolNames).toEqual(expect.arrayContaining(['Edit', 'Write', 'Bash']));
  });

  it.each([CLAUDE_SETTINGS, CODEX_HOOKS])('%s runs the architecture hook at Stop', (path) => {
    const commands = hookEntriesOf({ path, event: 'Stop' }).map(({ command }) => command);
    expect(commands.some((command) => command.includes(ARCHITECTURE_HOOK))).toBe(true);
  });

  it.each([CLAUDE_SETTINGS, CODEX_HOOKS])('%s runs every guard hook before a shell command', (path) => {
    const bashCommands = hookEntriesOf({ path, event: 'PreToolUse' })
      .filter(({ matcher }) => toolNamesOf({ matcher }).includes('Bash'))
      .map(({ command }) => command);
    expect(GUARD_HOOKS.filter((guard) => !bashCommands.some((command) => command.includes(guard)))).toEqual([]);
  });

  it('the pre-commit hook runs the three gates', () => {
    const preCommit = textOf({ path: PRE_COMMIT_HOOK });
    expect(PRE_COMMIT_GATES.filter((gate) => !preCommit.includes(gate))).toEqual([]);
  });

  it('prepare installs the git hooks', () => {
    expect(JSON.parse(textOf({ path: PACKAGE_MANIFEST })).scripts.prepare).toBe(`bash ${INSTALL_HOOKS_SCRIPT}`);
  });

  it('every pinned hook file is executable in the git index', () => {
    const modes = Object.fromEntries(
      execFileSync('git', ['ls-files', '-s', '--', ...hookScriptsOf()], { cwd: REPOSITORY_ROOT, encoding: 'utf8' })
        .trim()
        .split('\n')
        .map((line) => [line.slice(line.indexOf('\t') + 1), line.slice(0, MODE_LENGTH)]),
    );
    expect(hookScriptsOf().filter((path) => modes[path] !== EXECUTABLE_MODE)).toEqual([]);
  });

  it('pins the content of every hook script, in name order', () => {
    expect(hookScriptsOf().map((path) => sha256Of({ path }))).toEqual(HOOK_SHA256);
  });

  it.each(PULL_REQUEST_CHECKS)('the pull request template has the check: %s', (check) => {
    expect(textOf({ path: PULL_REQUEST_TEMPLATE })).toContain(check);
  });

  it('runs the architecture job on every pull request', () => {
    const workflow = textOf({ path: CI_WORKFLOW });
    const architectureJob = workflow.slice(workflow.indexOf('\n  architecture:\n'), workflow.indexOf('\n  ci-ok:'));
    expect(architectureJob).toContain('pnpm --filter @akasha/architecture test');
    expect(architectureJob).not.toContain('if:');
    expect(architectureJob).not.toContain('needs:');
  });

  it.each(HARNESS_PATHS)('the CI shared filter runs for harness change %s', (harnessPath) => {
    const workflow = textOf({ path: CI_WORKFLOW });
    const sharedStart = workflow.indexOf('shared:');
    const sharedFilter = workflow.slice(sharedStart, workflow.indexOf('product:', sharedStart));
    expect(sharedFilter).toContain(harnessPath);
  });
});
