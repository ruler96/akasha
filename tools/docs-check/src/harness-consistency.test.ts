import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXTERNAL_PROCESSOR_DISCLOSURES } from '@akasha/processors';
import { Rule } from '../../architecture/src/rules';
import { AGENTS_DOCUMENT, GeneratedBlock, REPOSITORY_ROOT } from './constants';
import { generatedBlocksIn } from './markers';

const HARNESS_DOCUMENT = '.claude/HARNESS.md';
const PULL_REQUEST_TEMPLATE = '.github/pull_request_template.md';
const CI_WORKFLOW = '.github/workflows/verify.yml';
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
