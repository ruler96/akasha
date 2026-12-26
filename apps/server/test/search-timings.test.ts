import { AgentRole, Tool, type HybridSearchOutcome } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { withBrainPorts } from './adapters/brain';
import { primaryOwner } from './owners';
import { callTool, obtainToken, toolContent } from './client';
import { embedEverySource } from './seed';
import { HASHING_EMBEDDER } from './hashing-embedder';

describe('search timings are for the owner only', () => {
  it('returns the timings to the owner and withholds them from a narrower role', async () => {
    await withBrainPorts({ owner: primaryOwner(), work: (ports) => embedEverySource({ ...ports, embedder: HASHING_EMBEDDER }) });
    const { access_token: ownerToken } = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
    const { access_token: mentorToken } = await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor });
    const ownerOutcome = toolContent(
      await callTool({ token: ownerToken, name: Tool.Search, args: { terms: ['roadmap'], question: 'roadmap plan' } }),
    ) as HybridSearchOutcome;
    const mentorOutcome = toolContent(
      await callTool({ token: mentorToken, name: Tool.Search, args: { terms: ['roadmap'], question: 'roadmap plan' } }),
    ) as HybridSearchOutcome;
    expect(ownerOutcome.timings).toBeDefined();
    expect(mentorOutcome).not.toHaveProperty('timings');
  });
});
