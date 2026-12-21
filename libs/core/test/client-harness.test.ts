import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MEMORY_PROTOCOL } from '../src';

const REPOSITORY_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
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

function fileAt({ path }: { path: string }): string {
  return readFileSync(`${REPOSITORY_ROOT}${path}`, 'utf8');
}

function protocolBlockOf({ document }: { document: string }): string {
  const afterHeading = document.slice(document.indexOf(PROTOCOL_HEADING));
  const opening = afterHeading.indexOf(FENCE);
  const bodyStart = afterHeading.indexOf('\n', opening) + 1;
  return afterHeading.slice(bodyStart, afterHeading.indexOf(`\n${FENCE}`, bodyStart));
}

describe('the docs and the plugin follow the protocol constant', () => {
  it('the protocol block of docs/connect-your-ai.md equals MEMORY_PROTOCOL', () => {
    expect(protocolBlockOf({ document: fileAt({ path: DOCUMENT }) })).toBe(MEMORY_PROTOCOL);
  });

  it('the marketplace lists the plugin and its source folder exists', () => {
    const marketplace = JSON.parse(fileAt({ path: MARKETPLACE })) as Marketplace;
    const [plugin] = marketplace.plugins;
    expect(plugin?.name).toBe('akasha');
    expect(plugin?.source).toBe('./plugins/claude-code');
    expect(existsSync(`${REPOSITORY_ROOT}${PLUGIN_ROOT}/.claude-plugin/plugin.json`)).toBe(true);
  });

  it('the plugin manifest parses and asks for the server address', () => {
    const manifest = JSON.parse(fileAt({ path: `${PLUGIN_ROOT}/.claude-plugin/plugin.json` })) as PluginManifest;
    expect(manifest.name).toBe('akasha');
    expect(Object.keys(manifest.userConfig)).toEqual(['akasha_url']);
  });

  it('the MCP connection is an HTTP server whose address comes from the plugin configuration', () => {
    const config = JSON.parse(fileAt({ path: `${PLUGIN_ROOT}/.mcp.json` })) as McpConfig;
    expect(config.mcpServers.akasha).toEqual({ type: 'http', url: '${user_config.akasha_url}' });
  });

  it.each(SKILL_NAMES)('the skill %s exists, is named after its folder and points at the protocol', (name) => {
    const skill = fileAt({ path: `${PLUGIN_ROOT}/skills/${name}/SKILL.md` });
    expect(skill).toContain(`name: ${name}`);
    expect(skill).toContain('akasha://protocol/memory');
  });

  it('the session start hook runs an existing script that only asks the model to call brief', () => {
    const config = JSON.parse(fileAt({ path: `${PLUGIN_ROOT}/hooks/hooks.json` })) as HooksConfig;
    const [entry] = config.hooks.SessionStart;
    const command = entry?.hooks[0]?.command;
    expect(command).toBe('"${CLAUDE_PLUGIN_ROOT}/hooks/session-start.sh"');
    const script = fileAt({ path: `${PLUGIN_ROOT}/hooks/session-start.sh` });
    expect(script).toContain('brief');
    expect(script).not.toMatch(SECRET_ACCESS_PATTERN);
  });

  it('the script prints valid hook output', () => {
    const script = fileAt({ path: `${PLUGIN_ROOT}/hooks/session-start.sh` });
    const printed = script.slice(script.indexOf("'{") + 1, script.lastIndexOf("}'") + 1);
    const output = JSON.parse(printed) as { hookSpecificOutput: { hookEventName: string; additionalContext: string } };
    expect(output.hookSpecificOutput.hookEventName).toBe('SessionStart');
  });
});
