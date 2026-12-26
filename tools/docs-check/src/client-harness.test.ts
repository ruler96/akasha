import { join } from 'node:path';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { describe, expect, it } from 'vitest';
import { MEMORY_PROTOCOL, SymlinkPolicy } from '@akasha/core';
import { REPOSITORY_ROOT } from './constants';

const DOCUMENT = 'docs/connect-your-ai.md';
const MARKETPLACE = '.claude-plugin/marketplace.json';
const PLUGIN_ROOT = 'plugins/claude-code';
const SKILL_NAMES = ['akasha-recall', 'akasha-remember', 'akasha-review', 'akasha-handoff'];
const PROTOCOL_HEADING = '## Memory protocol block';
const FENCE = '```';
const SECRET_ACCESS_PATTERN = /curl|wget|authorization|bearer|token=|\.env|keychain/i;

type PluginManifest = { name: string; version: string; userConfig: Record<string, unknown> };
type Marketplace = { name: string; plugins: { name: string; source: string }[] };
type McpConfig = { mcpServers: Record<string, { type: string; url: string }> };
type HooksConfig = { hooks: { SessionStart: { hooks: { type: string; command: string }[] }[] } };

const fileSystem = nodeFileSystemOf();

function fileAt({ path }: { path: string }): Promise<string> {
  return fileSystem.readText({ path: join(REPOSITORY_ROOT, path), symlinkPolicy: SymlinkPolicy.Follow });
}

function protocolBlockOf({ document }: { document: string }): string {
  const afterHeading = document.slice(document.indexOf(PROTOCOL_HEADING));
  const opening = afterHeading.indexOf(FENCE);
  const bodyStart = afterHeading.indexOf('\n', opening) + 1;
  return afterHeading.slice(bodyStart, afterHeading.indexOf(`\n${FENCE}`, bodyStart));
}

describe('the docs and the plugin follow the protocol constant', () => {
  it('the protocol block of docs/connect-your-ai.md equals MEMORY_PROTOCOL', async () => {
    expect(protocolBlockOf({ document: await fileAt({ path: DOCUMENT }) })).toBe(MEMORY_PROTOCOL);
  });

  it('the marketplace lists the plugin and its source folder exists', async () => {
    const marketplace = JSON.parse(await fileAt({ path: MARKETPLACE })) as Marketplace;
    const [plugin] = marketplace.plugins;
    expect(plugin?.name).toBe('akasha');
    expect(plugin?.source).toBe('./plugins/claude-code');
    expect(await fileSystem.existsOf({ path: join(REPOSITORY_ROOT, PLUGIN_ROOT, '.claude-plugin/plugin.json') })).toBe(true);
  });

  it('the plugin manifest parses and asks for the server address', async () => {
    const manifest = JSON.parse(await fileAt({ path: `${PLUGIN_ROOT}/.claude-plugin/plugin.json` })) as PluginManifest;
    expect(manifest.name).toBe('akasha');
    expect(Object.keys(manifest.userConfig)).toEqual(['akasha_url']);
  });

  it('the MCP connection is an HTTP server whose address comes from the plugin configuration', async () => {
    const config = JSON.parse(await fileAt({ path: `${PLUGIN_ROOT}/.mcp.json` })) as McpConfig;
    expect(config.mcpServers.akasha).toEqual({ type: 'http', url: '${user_config.akasha_url}' });
  });

  it.each(SKILL_NAMES)('the skill %s exists, is named after its folder and points at the protocol', async (name) => {
    const skill = await fileAt({ path: `${PLUGIN_ROOT}/skills/${name}/SKILL.md` });
    expect(skill).toContain(`name: ${name}`);
    expect(skill).toContain('akasha://protocol/memory');
  });

  it('the session start hook runs an existing script that only asks the model to call brief', async () => {
    const config = JSON.parse(await fileAt({ path: `${PLUGIN_ROOT}/hooks/hooks.json` })) as HooksConfig;
    const [entry] = config.hooks.SessionStart;
    const command = entry?.hooks[0]?.command;
    expect(command).toBe('"${CLAUDE_PLUGIN_ROOT}/hooks/session-start.sh"');
    const script = await fileAt({ path: `${PLUGIN_ROOT}/hooks/session-start.sh` });
    expect(script).toContain('brief');
    expect(script).not.toMatch(SECRET_ACCESS_PATTERN);
  });

  it('the script prints valid hook output', async () => {
    const script = await fileAt({ path: `${PLUGIN_ROOT}/hooks/session-start.sh` });
    const printed = script.slice(script.indexOf("'{") + 1, script.lastIndexOf("}'") + 1);
    const output = JSON.parse(printed) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } };
    expect(output.hookSpecificOutput.hookEventName).toBe('SessionStart');
  });
});
