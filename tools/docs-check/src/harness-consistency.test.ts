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
const GUARD_HOOKS = ['guard-secrets.sh', 'guard-git-add-all.sh', 'guard-verify-records.sh', 'guard-architecture.sh'];
const PRE_COMMIT_GATES = ['pnpm --filter @akasha/architecture test', 'pnpm dead-code', 'gitleaks git --staged --redact'];
const HOOK_SHA256: Record<string, string> = {};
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

const sha256Of = ({ path }: { path: string }): string => createHash('sha256').update(readFileSync(join(REPOSITORY_ROOT, path))).digest('hex');

const hookScriptsOf = (): string[] =>
  [...readdirSync(join(REPOSITORY_ROOT, HOOKS_DIRECTORY)).filter((name) => name.endsWith('.sh')).map((name) => `${HOOKS_DIRECTORY}/${name}`), PRE_COMMIT_HOOK, INSTALL_HOOKS_SCRIPT].sort();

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

  it.each([CLAUDE_SETTINGS, CODEX_HOOKS])('%s runs every guard hook before a tool call', (path) => {
    const commands = hookEntriesOf({ path, event: 'PreToolUse' }).map(({ command }) => command);
    expect(GUARD_HOOKS.filter((guard) => !commands.some((command) => command.includes(guard)))).toEqual([]);
  });

  it('the pre-commit hook runs the three gates', () => {
    const preCommit = textOf({ path: PRE_COMMIT_HOOK });
    expect(PRE_COMMIT_GATES.filter((gate) => !preCommit.includes(gate))).toEqual([]);
  });

  it('prepare installs the git hooks', () => {
    expect(JSON.parse(textOf({ path: PACKAGE_MANIFEST })).scripts.prepare).toBe(`bash ${INSTALL_HOOKS_SCRIPT}`);
  });

  it('pins the content of every hook script', () => {
    const hashes = Object.fromEntries(hookScriptsOf().map((path) => [path, sha256Of({ path })]));
    expect(hashes).toEqual(HOOK_SHA256);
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
