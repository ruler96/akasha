import { access, constants } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SymlinkPolicy } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { nodeProcessSpawnerOf } from '@akasha/process-adapters';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DIRECTORY_PREFIX, MARKETPLACE_DIRECTORY, PLUGIN_DIRECTORY } from './constants';
import { isClaudeAvailable, validate } from './plugin';

const fileSystem = nodeFileSystemOf();
const processSpawner = nodeProcessSpawnerOf();

const SKILLS_DIRECTORY = 'skills';
const SKILL_FILE = 'SKILL.md';
const FRONTMATTER_PATTERN = /^---\nname: (\S+)\ndescription: .+\n---\n/;
const PLUGIN_ROOT_VARIABLE = '${CLAUDE_PLUGIN_ROOT}';
const SESSION_START_EVENT = 'SessionStart';
const BRIEF_TOOL = 'brief';

type Marketplace = { name: string; plugins: { name: string; source: string }[] };
type HooksFile = { hooks: Record<string, { hooks: { type: string; command: string }[] }[]> };
type HookOutput = { hookSpecificOutput: { hookEventName: string; additionalContext: string } };

let configurationDirectory: string;

async function readJson<Shape>({ path }: { path: string }): Promise<Shape> {
  return JSON.parse(await fileSystem.readText({ path, symlinkPolicy: SymlinkPolicy.Follow })) as Shape;
}

beforeAll(async () => {
  configurationDirectory = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: DIRECTORY_PREFIX });
});

afterAll(async () => {
  await fileSystem.removeTree({ path: configurationDirectory });
});

describe('the Claude Code plugin files', () => {
  it('lists the plugin in the marketplace at a source that holds its manifest', async () => {
    const marketplace = await readJson<Marketplace>({ path: join(MARKETPLACE_DIRECTORY, '.claude-plugin', 'marketplace.json') });
    const [entry] = marketplace.plugins;
    if (entry === undefined) throw new Error('The marketplace lists no plugin');
    expect(entry.name).toBe('akasha');
    const manifest = await readJson<{ name: string }>({ path: join(MARKETPLACE_DIRECTORY, entry.source, '.claude-plugin', 'plugin.json') });
    expect(manifest.name).toBe(entry.name);
  });

  it('gives every skill a frontmatter with its name and description', async () => {
    const names = ['akasha-recall', 'akasha-remember', 'akasha-review', 'akasha-handoff'];
    const skills = await Promise.all(
      names.map((name) =>
        fileSystem.readText({ path: join(PLUGIN_DIRECTORY, SKILLS_DIRECTORY, name, SKILL_FILE), symlinkPolicy: SymlinkPolicy.Follow }),
      ),
    );
    expect(skills.map((skill) => FRONTMATTER_PATTERN.exec(skill)?.[1])).toEqual(names);
  });

  it('declares an executable session start hook whose command quotes the plugin root', async () => {
    const { hooks } = await readJson<HooksFile>({ path: join(PLUGIN_DIRECTORY, 'hooks', 'hooks.json') });
    const command = hooks[SESSION_START_EVENT]?.[0]?.hooks[0]?.command;
    expect(command).toBe(`"${PLUGIN_ROOT_VARIABLE}/hooks/session-start.sh"`);
    await access(join(PLUGIN_DIRECTORY, 'hooks', 'session-start.sh'), constants.X_OK);
  });

  it('prints the session start context that sends the agent to the brief tool', () => {
    const { stdout: output } = processSpawner.executeSync({ program: join(PLUGIN_DIRECTORY, 'hooks', 'session-start.sh'), args: [] });
    const { hookSpecificOutput } = JSON.parse(output) as HookOutput;
    expect(hookSpecificOutput.hookEventName).toBe(SESSION_START_EVENT);
    expect(hookSpecificOutput.additionalContext).toContain(BRIEF_TOOL);
  });
});

describe.runIf(isClaudeAvailable())('claude plugin validate', () => {
  it('accepts the plugin and the marketplace without touching the real configuration', () => {
    const targets = [PLUGIN_DIRECTORY, join(MARKETPLACE_DIRECTORY, '.claude-plugin', 'marketplace.json')];
    targets.forEach((target) => {
      const { status, output } = validate({ target, configurationDirectory });
      expect(status, output).toBe(0);
      expect(output).not.toContain('without quotes');
    });
  });
});
