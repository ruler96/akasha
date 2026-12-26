import { tmpdir } from 'node:os';
import { AgentRole, ConnectionBoxMode, Domain, MediaType, Sensitivity, Tool } from '@akasha/core';
import { nodeFileSystemOf } from '@akasha/file-system-adapters';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser } from './browser';
import type { SignedInBrowser } from './types/browser.types';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { callTool, contentOfCall } from './mcp-client';
import { connect } from './oauth';
import type { Connection } from './types/oauth.types';
import { migrateDatabase, AiMode, startServer } from './server';
import type { RunningServerHandle } from './types/server.types';

const fileSystem = nodeFileSystemOf();

const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const CLIENT = { slug: 'client-alpha', name: 'Client Alpha', domain: Domain.Work, sensitivity: Sensitivity.Secret, restricted: true };
const CAREER_TEXT = 'Roadmap memo\nPending: send the synthetic roadmap to Marta';
const CLIENT_TEXT = 'Kickoff memo\nPending: renew the synthetic alpha contract';
const NOT_FOUND = 'Handoff not found';
const CLAUDE_CODE = 'claude-code';
const GROK = 'grok-routine';
const CLAUDE_APP = 'claude-app';

type Handoff = { handoffId: number; sensitivity: string; injectionSuspected: boolean };
type HandoffList = { handoffs: { id: number; title: string; boxSlug: string; pickupCount: number }[]; nextCursor: number | null };
type Resumed = {
  id: number;
  title: string;
  goal: string;
  currentState: string;
  openQuestions: string[];
  decisions: string[];
  nextSteps: string[];
  sources: { sourceId: string; title: string; box: string }[];
  pickups: { model: string }[];
};
type Brief = { handoffs: { open: number; newest: { title: string } | null; line: string | null } };
type Remembered = { sourceId: string };

let directory: string;
let server: RunningServerHandle;
let browser: SignedInBrowser;
let owner: Connection;
let otherAi: Connection;
let noBoxConnection: Connection;
let careerSourceId: string;
let clientSourceId: string;

function handoffArgs({ box, title, sourceIds }: { box: typeof CAREER; title: string; sourceIds: string[] }) {
  return {
    title,
    goal: 'Finish the synthetic roadmap',
    currentState: 'Draft written',
    decisions: ['Keep the synthetic layout'],
    nextSteps: ['Send the draft to Marta'],
    openQuestions: ['Who signs off?'],
    sourceIds,
    model: CLAUDE_CODE,
    box: box.slug,
    domain: box.domain,
    sensitivity: box.sensitivity,
  };
}

async function remember({ box, title, text }: { box: typeof CAREER; title: string; text: string }): Promise<string> {
  const stored = await contentOfCall<Remembered>({
    token: owner.accessToken,
    name: Tool.Remember,
    args: { sourceType: MediaType.Note, title, model: 'e2e', text, box: box.slug, domain: box.domain, sensitivity: box.sensitivity },
  });
  return stored.sourceId;
}

beforeAll(async () => {
  directory = await fileSystem.makeTemporaryDirectory({ parent: tmpdir(), prefix: DIRECTORY_PREFIX });
  migrateDatabase({ directory });
  server = await startServer({ directory, ai: AiMode.Local });
  browser = await openBrowser();
  const mcpAddress = await enrollPasskey({
    page: browser.page,
    inviteAddress: await createInvite({ directory, label: 'e2e handoff owner' }),
  });
  expect(mcpAddress).toBeTruthy();
  owner = await connect({ page: browser.page, role: AgentRole.Owner });
  await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: CAREER });
  await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: CLIENT });
  careerSourceId = await remember({ box: CAREER, title: 'Career memo', text: CAREER_TEXT });
  clientSourceId = await remember({ box: CLIENT, title: 'Client memo', text: CLIENT_TEXT });
  otherAi = await connect({ page: browser.page, role: AgentRole.Mentor });
  await contentOfCall({ token: otherAi.accessToken, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.All } });
  noBoxConnection = await connect({ page: browser.page, role: AgentRole.Legal });
  await contentOfCall({ token: noBoxConnection.accessToken, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.All } });
}, 300_000);

afterAll(async () => {
  await browser?.browser.close();
  await server?.stop();
  await fileSystem.removeTree({ path: directory });
});

describe('a session handed from one AI to another', () => {
  let handoffId: number;

  it('client A writes a handoff that references a source of its box', async () => {
    const handoff = await contentOfCall<Handoff>({
      token: owner.accessToken,
      name: Tool.Handoff,
      args: handoffArgs({ box: CAREER, title: 'Roadmap handoff', sourceIds: [careerSourceId] }),
    });
    handoffId = handoff.handoffId;
    expect(handoff).toMatchObject({ sensitivity: Sensitivity.Personal, injectionSuspected: false });
  });

  it('client B lists the handoff, resumes it and the pickup is recorded by its model', async () => {
    const listed = await contentOfCall<HandoffList>({ token: otherAi.accessToken, name: Tool.Handoffs, args: {} });
    expect(listed.handoffs).toEqual([
      expect.objectContaining({ id: handoffId, title: 'Roadmap handoff', boxSlug: CAREER.slug, pickupCount: 0 }),
    ]);
    const resumed = await contentOfCall<Resumed>({
      token: otherAi.accessToken,
      name: Tool.ResumeHandoff,
      args: { handoffId, model: GROK },
    });
    expect(resumed).toMatchObject({
      title: 'Roadmap handoff',
      goal: 'Finish the synthetic roadmap',
      currentState: 'Draft written',
      openQuestions: ['Who signs off?'],
    });
    expect(resumed.decisions).toEqual(['Keep the synthetic layout']);
    expect(resumed.nextSteps).toEqual(['Send the draft to Marta']);
    expect(resumed.sources).toEqual([{ sourceId: careerSourceId, title: 'Career memo', box: CAREER.slug }]);
    expect(resumed.pickups.map((pickup) => pickup.model)).toEqual([GROK]);
  });

  it('a connection without the box sees no trace of the restricted handoff, and resume answers as for an unknown id', async () => {
    await contentOfCall<Handoff>({
      token: owner.accessToken,
      name: Tool.Handoff,
      args: handoffArgs({ box: CLIENT, title: 'Restricted handoff', sourceIds: [clientSourceId] }),
    });
    const listed = await contentOfCall<HandoffList>({ token: noBoxConnection.accessToken, name: Tool.Handoffs, args: {} });
    expect(JSON.stringify(listed)).not.toContain('Restricted handoff');
    expect(JSON.stringify(listed)).not.toContain(clientSourceId);
    const briefWithoutBox = await contentOfCall<Brief>({ token: noBoxConnection.accessToken, name: Tool.Brief, args: {} });
    expect(briefWithoutBox.handoffs.newest?.title).not.toBe('Restricted handoff');
    expect(JSON.stringify(briefWithoutBox)).not.toContain('Restricted handoff');
    const hidden = await callTool({
      token: noBoxConnection.accessToken,
      name: Tool.ResumeHandoff,
      args: { handoffId: 999_999, model: CLAUDE_APP },
    });
    const restrictedId = (await contentOfCall<HandoffList>({ token: owner.accessToken, name: Tool.Handoffs, args: {} })).handoffs.find(
      (row) => row.title === 'Restricted handoff',
    )?.id;
    if (restrictedId === undefined) throw new Error('The restricted handoff is missing for the owner');
    const denied = await callTool({
      token: noBoxConnection.accessToken,
      name: Tool.ResumeHandoff,
      args: { handoffId: restrictedId, model: CLAUDE_APP },
    });
    expect(denied.isError).toBe(true);
    expect(denied.texts).toEqual(hidden.texts);
    expect(denied.texts).toEqual([NOT_FOUND]);
  });

  it('brief of client B counts the open handoffs it can see', async () => {
    const brief = await contentOfCall<Brief>({ token: otherAi.accessToken, name: Tool.Brief, args: {} });
    expect(brief.handoffs.open).toBe(1);
    expect(brief.handoffs.newest?.title).toBe('Roadmap handoff');
  });

  it('client B closes the handoff, and it no longer lists or resumes', async () => {
    await contentOfCall({ token: otherAi.accessToken, name: Tool.CloseHandoff, args: { handoffId } });
    const listed = await contentOfCall<HandoffList>({ token: otherAi.accessToken, name: Tool.Handoffs, args: {} });
    expect(listed.handoffs.map((row) => row.id)).not.toContain(handoffId);
    const resumed = await callTool({ token: otherAi.accessToken, name: Tool.ResumeHandoff, args: { handoffId, model: GROK } });
    expect(resumed.texts).toEqual([NOT_FOUND]);
  });
});
