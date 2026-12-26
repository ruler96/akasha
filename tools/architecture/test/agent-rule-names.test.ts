import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Rule } from '../src/rules';

const REPOSITORY_ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const AGENTS_DOCUMENT = 'AGENTS.md';
const HARNESS_DOCUMENT = '.claude/HARNESS.md';
const RULE_PHRASE_PATTERN = /((?:`[a-z-]+`(?:, | and | or )?)+) rules?\b/g;
const BACKTICKED_NAME_PATTERN = /`([a-z-]+)`/g;

const textOf = ({ path }: { path: string }): string => readFileSync(join(REPOSITORY_ROOT, path), 'utf8');

const capturedTextOf = ({ match }: { match: RegExpMatchArray }): string[] =>
  match.slice(1).filter((captured): captured is string => captured !== undefined);

const ruleNamesIn = ({ text }: { text: string }): string[] =>
  [...text.matchAll(RULE_PHRASE_PATTERN)].flatMap((phraseMatch) =>
    capturedTextOf({ match: phraseMatch }).flatMap((phrase) =>
      [...phrase.matchAll(BACKTICKED_NAME_PATTERN)].flatMap((nameMatch) => capturedTextOf({ match: nameMatch })),
    ),
  );

describe('agent documents name the architecture rules', () => {
  it.each(Object.values(Rule))('AGENTS.md names the %s architecture rule', (rule) => {
    expect(textOf({ path: AGENTS_DOCUMENT })).toContain(`\`${rule}\``);
  });

  it.each([AGENTS_DOCUMENT, HARNESS_DOCUMENT])('%s names only architecture rules that exist', (path) => {
    const knownRules: string[] = Object.values(Rule);
    const unknownRules = ruleNamesIn({ text: textOf({ path }) }).filter((name) => !knownRules.includes(name));
    expect(unknownRules).toEqual([]);
  });
});
