import { AgentRole } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { callProtocol, obtainToken, readProtocolBody } from './client';
import { primaryOwner } from './owners';
import published from './fixtures/published-descriptions.json';

type Listed = { name: string; title?: string; description?: string; uri?: string };

async function listedOf({ method }: { method: string }): Promise<Listed[]> {
  const { access_token: token } = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
  const body = (await readProtocolBody(await callProtocol({ token, method, params: {} }))) as unknown as {
    result: Record<string, Listed[]>;
  };
  const [listed] = Object.values(body.result);
  if (listed === undefined) throw new Error(`Listing without items: ${method}`);
  return listed.sort((first, second) => first.name.localeCompare(second.name));
}

function describedOf({ listed, keys }: { listed: Listed[]; keys: (keyof Listed)[] }): Partial<Listed>[] {
  return listed.map((item) => Object.fromEntries(keys.map((key) => [key, item[key]]).filter(([, value]) => value !== undefined)));
}

describe('published descriptions', () => {
  it('publishes the tool descriptions exactly as recorded', async () => {
    expect(describedOf({ listed: await listedOf({ method: 'tools/list' }), keys: ['name', 'description'] })).toEqual(published.tools);
  });

  it('publishes the prompt descriptions exactly as recorded', async () => {
    expect(describedOf({ listed: await listedOf({ method: 'prompts/list' }), keys: ['name', 'title', 'description'] })).toEqual(
      published.prompts,
    );
  });

  it('publishes the resource descriptions exactly as recorded', async () => {
    expect(describedOf({ listed: await listedOf({ method: 'resources/list' }), keys: ['name', 'title', 'description', 'uri'] })).toEqual(
      published.resources,
    );
  });
});
