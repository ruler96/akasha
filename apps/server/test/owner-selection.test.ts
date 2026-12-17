import { SELF } from 'cloudflare:test';
import { AgentRole, Domain, Sensitivity, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { CREDENTIAL_ID_PREFIX_LENGTH, MEDIA_ROUTE, OWNER_SELECTION_LIMITED_MESSAGE } from '../src/constants';
import { approve } from './approval-client';
import { callTool, obtainToken, ORIGIN_ADDRESS, toolContent, toolError, type ProtocolResponse } from './client';
import { primaryOwner } from './owners';

const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const SHA256 = 'a'.repeat(64);
const STATUS_FORBIDDEN = 403;
const STATUS_NOT_FOUND = 404;
const ACCEPTED = 'accepted';
const APPROVAL_REQUIRED = 'approval_required';
const OTHER_BOX = { slug: 'other', name: 'Other', domain: Domain.Work, sensitivity: Sensitivity.Personal };

const OWNER_TOOL_ARGUMENTS: Record<string, Record<string, unknown>> = {
  [Tool.ExportRecords]: {},
  [Tool.ImportSources]: { items: [{}] },
  [Tool.RestoreRecords]: { records: [{}], isLastBatch: true },
  [Tool.AcceptFacts]: { externalReferencePrefix: 'x' },
  [Tool.MergeEntities]: { fromEntityId: 1, intoEntityId: 2 },
  [Tool.LinkIdentity]: { entityAId: 1, entityBId: 2 },
  [Tool.Forget]: { sourceId: 'source-1' },
  [Tool.CorrectFact]: { factId: 1, newObject: 'new', validFrom: '2026-12-01' },
  [Tool.ReviewFact]: { factId: 1, verdict: ACCEPTED },
  [Tool.ReviewRelationship]: { edgeId: 1, verdict: ACCEPTED },
  [Tool.CreateBox]: OTHER_BOX,
  [Tool.RenameBox]: { slug: CAREER.slug, name: 'Renamed' },
  [Tool.ArchiveBox]: { slug: CAREER.slug },
  [Tool.SetBoxRestriction]: { slug: CAREER.slug, restricted: true },
  [Tool.ListConnections]: {},
  [Tool.RevokeConnection]: { grantId: 'grant-1' },
  [Tool.ListPasskeys]: {},
  [Tool.RevokePasskey]: { credentialIdPrefix: 'a'.repeat(CREDENTIAL_ID_PREFIX_LENGTH) },
};

async function ownerToken(): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner })).access_token;
}

async function limitedOwnerToken(): Promise<string> {
  const token = await ownerToken();
  await callTool({ token, name: Tool.CreateBox, args: CAREER });
  const stored = await callTool({ token, name: Tool.SetConnectionBoxes, args: { mode: 'selected', boxes: [CAREER.slug] } });
  expect(toolError(stored)).toBeNull();
  return token;
}

function mediaRequest({ token, method }: { token: string; method: string }): Promise<Response> {
  const body = method === 'PUT' ? new TextEncoder().encode('bytes') : undefined;
  const headers: Record<string, string> = { authorization: `Bearer ${token}`, 'content-type': 'image/png' };
  return SELF.fetch(`${ORIGIN_ADDRESS}${MEDIA_ROUTE}/${SHA256}`, { method, headers, body });
}

function refusedTools({ responses }: { responses: [string, ProtocolResponse][] }): string[] {
  return responses.filter(([, response]) => toolError(response) !== OWNER_SELECTION_LIMITED_MESSAGE).map(([name]) => name);
}

describe('an owner connection limited to some boxes', () => {
  it('refuses every account-wide and id-addressed owner tool', async () => {
    const token = await limitedOwnerToken();
    const responses = await Promise.all(
      Object.entries(OWNER_TOOL_ARGUMENTS).map(async ([name, args]): Promise<[string, ProtocolResponse]> => [
        name,
        await callTool({ token, name, args }),
      ]),
    );
    expect(refusedTools({ responses })).toEqual([]);
  });

  it('still reads and writes inside its own selection', async () => {
    const token = await limitedOwnerToken();
    const boxes = await callTool({ token, name: Tool.ListBoxes, args: {} });
    expect(toolError(boxes)).toBeNull();
    expect(JSON.stringify(boxes)).toContain(CAREER.slug);
  });

  it('refuses media upload and download', async () => {
    const token = await limitedOwnerToken();
    const responses = await Promise.all(['PUT', 'GET'].map((method) => mediaRequest({ token, method })));
    expect(responses.map((response) => response.status)).toEqual([STATUS_FORBIDDEN, STATUS_FORBIDDEN]);
    expect(await responses[0]?.text()).toBe(OWNER_SELECTION_LIMITED_MESSAGE);
  });
});

describe('an unrestricted owner connection', () => {
  it('keeps every owner tool, answered or not', async () => {
    const token = await ownerToken();
    const unanswered = await callTool({ token, name: Tool.ExportRecords, args: {} });
    expect(toolError(unanswered)).toBeNull();
    await callTool({ token, name: Tool.SetConnectionBoxes, args: { mode: 'all' } });
    const answered = await Promise.all(
      [Tool.ExportRecords, Tool.ListConnections, Tool.ListPasskeys].map((name) => callTool({ token, name, args: {} })),
    );
    expect(answered.map((response) => toolError(response))).toEqual([null, null, null]);
    const created = await callTool({ token, name: Tool.CreateBox, args: OTHER_BOX });
    expect(toolError(created)).toBeNull();
  });

  it('keeps media routes, answered or not', async () => {
    const token = await ownerToken();
    expect((await mediaRequest({ token, method: 'GET' })).status).toBe(STATUS_NOT_FOUND);
    await callTool({ token, name: Tool.SetConnectionBoxes, args: { mode: 'all' } });
    expect((await mediaRequest({ token, method: 'GET' })).status).toBe(STATUS_NOT_FOUND);
  });
});

describe('an owner connection widening its own selection', () => {
  function approvalIdOf({ response }: { response: ProtocolResponse }): string {
    const { approval_url: approvalUrl } = toolContent(response) as { approval_url: string };
    return approvalUrl.slice(approvalUrl.lastIndexOf('/') + 1);
  }

  async function widenedToken(): Promise<{ token: string; response: ProtocolResponse }> {
    const token = await limitedOwnerToken();
    const response = await callTool({ token, name: Tool.SetConnectionBoxes, args: { mode: 'all' } });
    return { token, response };
  }

  it('needs the passkey to go back to all, and keeps every owner tool refused until then', async () => {
    const { token, response } = await widenedToken();
    expect((toolContent(response) as { state: string }).state).toBe(APPROVAL_REQUIRED);
    const exported = await callTool({ token, name: Tool.ExportRecords, args: {} });
    expect(toolError(exported)).toBe(OWNER_SELECTION_LIMITED_MESSAGE);
    expect((await approve({ id: approvalIdOf({ response }), owner: primaryOwner() })).status).toBe(200);
    expect(toolError(await callTool({ token, name: Tool.ExportRecords, args: {} }))).toBeNull();
  });

  it('needs the passkey to add a box that is not selected, even an unrestricted one', async () => {
    await callTool({ token: await ownerToken(), name: Tool.CreateBox, args: OTHER_BOX });
    const token = await limitedOwnerToken();
    const response = await callTool({
      token,
      name: Tool.SetConnectionBoxes,
      args: { mode: 'selected', boxes: [CAREER.slug, OTHER_BOX.slug] },
    });
    expect((toolContent(response) as { state: string }).state).toBe(APPROVAL_REQUIRED);
    const boxes = await callTool({ token, name: Tool.ListBoxes, args: {} });
    expect(JSON.stringify(boxes)).not.toContain(OTHER_BOX.slug);
  });

  it('narrows at once', async () => {
    const token = await limitedOwnerToken();
    const response = await callTool({ token, name: Tool.SetConnectionBoxes, args: { mode: 'selected', boxes: [CAREER.slug] } });
    expect(toolError(response)).toBeNull();
    expect((toolContent(response) as { state: string }).state).toBe('selected');
  });
});
