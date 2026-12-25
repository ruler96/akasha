import { testWorker } from './adapters/test-worker';
import {
  AgentRole,
  CURRENT_EXPORT_FORMAT,
  Domain,
  HTTP_FORBIDDEN_STATUS_CODE,
  HTTP_NOT_FOUND_STATUS_CODE,
  Sensitivity,
  Tool,
} from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { CREDENTIAL_ID_PREFIX_LENGTH, MEDIA_ROUTE, OWNER_SELECTION_LIMITED_MESSAGE } from '../src/constants';
import { approve } from './approval-client';
import { callTool, fetchFromNewAddress, obtainToken, ORIGIN_ADDRESS, toolContent, toolError, type ProtocolResponse } from './client';
import { primaryOwner } from './owners';

const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const SHA256 = 'a'.repeat(64);
const ACCEPTED = 'accepted';
const APPROVAL_REQUIRED = 'approval_required';
const OTHER_BOX = { slug: 'other', name: 'Other', domain: Domain.Work, sensitivity: Sensitivity.Personal };

const OWNER_TOOL_ARGUMENTS: Record<string, Record<string, unknown>> = {
  [Tool.ExportRecords]: {},
  [Tool.ImportSources]: { items: [{}] },
  [Tool.RestoreRecords]: { records: [{}], format: CURRENT_EXPORT_FORMAT, isLastBatch: true },
  [Tool.AcceptFacts]: { externalReferencePrefix: 'x' },
  [Tool.VerifySources]: { maxSources: 1 },
  [Tool.MoveSources]: { sourceIds: ['source-1'], toBox: OTHER_BOX.slug },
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

async function answerAllWithPasskey({ token }: { token: string }): Promise<void> {
  const { approval_url: approvalUrl } = toolContent(await callTool({ token, name: Tool.SetConnectionBoxes, args: { mode: 'all' } })) as {
    approval_url: string;
  };
  expect((await approve({ id: approvalUrl.slice(approvalUrl.lastIndexOf('/') + 1), owner: primaryOwner() })).status).toBe(200);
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
  return testWorker.fetch(`${ORIGIN_ADDRESS}${MEDIA_ROUTE}/${SHA256}`, { method, headers, body });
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
    expect(responses.map((response) => response.status)).toEqual([HTTP_FORBIDDEN_STATUS_CODE, HTTP_FORBIDDEN_STATUS_CODE]);
    expect(await responses[0]?.text()).toBe(OWNER_SELECTION_LIMITED_MESSAGE);
  });
});

describe('an unrestricted owner connection', () => {
  it('keeps every owner tool, answered or not', async () => {
    const token = await ownerToken();
    const unanswered = await callTool({ token, name: Tool.ExportRecords, args: {} });
    expect(toolError(unanswered)).toBeNull();
    await answerAllWithPasskey({ token });
    const answered = await Promise.all(
      [Tool.ExportRecords, Tool.ListConnections, Tool.ListPasskeys].map((name) => callTool({ token, name, args: {} })),
    );
    expect(answered.map((response) => toolError(response))).toEqual([null, null, null]);
    const created = await callTool({ token, name: Tool.CreateBox, args: OTHER_BOX });
    expect(toolError(created)).toBeNull();
  });

  it('keeps media routes, answered or not', async () => {
    const token = await ownerToken();
    expect((await mediaRequest({ token, method: 'GET' })).status).toBe(HTTP_NOT_FOUND_STATUS_CODE);
    await answerAllWithPasskey({ token });
    expect((await mediaRequest({ token, method: 'GET' })).status).toBe(HTTP_NOT_FOUND_STATUS_CODE);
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

describe('an owner connection limited to some boxes learns nothing about restricted or archived boxes', () => {
  const RESTRICTED_BOX = {
    slug: 'client-alpha',
    name: 'Client Alpha',
    domain: Domain.Work,
    sensitivity: Sensitivity.Secret,
    restricted: true,
  };
  const ARCHIVED_BOX = { slug: 'old-project', name: 'Old project', domain: Domain.Work, sensitivity: Sensitivity.Personal };
  const UNKNOWN_SLUG = 'no-such-box';

  async function limitedTokenBesideHiddenBoxes(): Promise<string> {
    const administrator = await ownerToken();
    await callTool({ token: administrator, name: Tool.CreateBox, args: OTHER_BOX });
    await callTool({ token: administrator, name: Tool.CreateBox, args: RESTRICTED_BOX });
    await callTool({ token: administrator, name: Tool.CreateBox, args: ARCHIVED_BOX });
    await callTool({ token: administrator, name: Tool.ArchiveBox, args: { slug: ARCHIVED_BOX.slug } });
    return limitedOwnerToken();
  }

  async function answerFor({ token, slug }: { token: string; slug: string }): Promise<string> {
    const response = await callTool({ token, name: Tool.SetConnectionBoxes, args: { mode: 'selected', boxes: [slug] } });
    expect(toolError(response)).toBeNull();
    const content = toolContent(response) as { approval_url: string; boxes_needing_approval: string[] };
    expect(content.boxes_needing_approval).toEqual([slug]);
    return JSON.stringify({ ...content, approval_url: '', boxes_needing_approval: [] });
  }

  it('offers only the unrestricted, unarchived boxes and the ones already selected', async () => {
    const token = await limitedTokenBesideHiddenBoxes();
    const setup = toolContent(await callTool({ token, name: Tool.ConnectionSetup, args: {} })) as { boxes: { slug: string }[] };
    const slugs = setup.boxes.map((box) => box.slug);
    expect(slugs).toEqual(expect.arrayContaining([CAREER.slug, OTHER_BOX.slug]));
    expect(slugs).not.toContain(RESTRICTED_BOX.slug);
    expect(slugs).not.toContain(ARCHIVED_BOX.slug);
  });

  it('keeps offering a restricted box that is already selected', async () => {
    const token = await ownerToken();
    await callTool({ token, name: Tool.CreateBox, args: RESTRICTED_BOX });
    await callTool({ token, name: Tool.SetConnectionBoxes, args: { mode: 'selected', boxes: [RESTRICTED_BOX.slug] } });
    const setup = toolContent(await callTool({ token, name: Tool.ConnectionSetup, args: {} })) as { boxes: { slug: string }[] };
    expect(setup.boxes.map((box) => box.slug)).toContain(RESTRICTED_BOX.slug);
  });

  it('answers unknown, restricted and archived slugs with the same approval request', async () => {
    const token = await limitedTokenBesideHiddenBoxes();
    const answers = await Promise.all([UNKNOWN_SLUG, RESTRICTED_BOX.slug, ARCHIVED_BOX.slug].map((slug) => answerFor({ token, slug })));
    expect(new Set(answers).size).toBe(1);
  });

  it('still tells an unrestricted owner connection that a slug does not exist', async () => {
    const token = await ownerToken();
    expect(toolError(await callTool({ token, name: Tool.SetConnectionBoxes, args: { mode: 'selected', boxes: [UNKNOWN_SLUG] } }))).toBe(
      'Box not found',
    );
  });
});

describe('the approval page of an owner connection asking for all boxes', () => {
  it('says it grants every box and the account-wide owner tools', async () => {
    const token = await limitedOwnerToken();
    const response = await callTool({ token, name: Tool.SetConnectionBoxes, args: { mode: 'all' } });
    const { approval_url: approvalUrl } = toolContent(response) as { approval_url: string };
    const page = await (await fetchFromNewAddress({ url: approvalUrl })).text();
    expect(page).toContain(
      'Todas as caixas, incluindo as restritas, e as ferramentas da conta do dono (exportar, importar, conexões, chaves de acesso)',
    );
    expect(page).not.toContain('non-restricted');
  });
});

describe('the box question of an owner and of every other role', () => {
  it('needs the passkey once to move an owner connection from unanswered to all', async () => {
    const token = await ownerToken();
    const response = await callTool({ token, name: Tool.SetConnectionBoxes, args: { mode: 'all' } });
    expect((toolContent(response) as { state: string }).state).toBe(APPROVAL_REQUIRED);
    const { approval_url: approvalUrl } = toolContent(response) as { approval_url: string };
    expect((await approve({ id: approvalUrl.slice(approvalUrl.lastIndexOf('/') + 1), owner: primaryOwner() })).status).toBe(200);
    expect((toolContent(await callTool({ token, name: Tool.ConnectionSetup, args: {} })) as { state: string }).state).toBe('all');
    const again = await callTool({ token, name: Tool.SetConnectionBoxes, args: { mode: 'all' } });
    expect((toolContent(again) as { state: string }).state).toBe('all');
  });

  it('names every box, restricted included, as option one for the owner only', async () => {
    const owner = toolContent(await callTool({ token: await ownerToken(), name: Tool.ConnectionSetup, args: {} })) as {
      allBoxesOption: string;
    };
    expect(owner.allBoxesOption).toBe('every box, including restricted (asks for your passkey once)');
    const mentor = toolContent(
      await callTool({
        token: (await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor })).access_token,
        name: Tool.ConnectionSetup,
        args: {},
      }),
    ) as { allBoxesOption: string };
    expect(mentor.allBoxesOption).toBe('every non-restricted box this role allows');
  });
});
