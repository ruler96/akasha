import { AgentRole, Domain, Sensitivity, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { callTool, obtainToken, toolContent, toolError } from './client';
import { primaryOwner } from './owners';

type Handoff = { handoffId: number };
type Attachment = { sourceId: string; title: string; box: string };
type Resumed = { attachments: Attachment[]; hiddenAttachmentCount: number };

const HOME_BOX = { slug: 'home-attachments', name: 'Home attachments', domain: Domain.Home, sensitivity: Sensitivity.Personal };
const VAULT_BOX = {
  slug: 'vault-attachments',
  name: 'Vault attachments',
  domain: Domain.Home,
  sensitivity: Sensitivity.Personal,
  restricted: true,
};
const HANDOFF_MODEL = 'claude-code';
const OTHER_MODEL = 'grok-routine';

async function ownerToken(): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner })).access_token;
}

async function mentorToken(): Promise<string> {
  return (await obtainToken({ owner: primaryOwner(), role: AgentRole.Mentor })).access_token;
}

async function ensureBox(box: typeof HOME_BOX | typeof VAULT_BOX): Promise<void> {
  await callTool({ token: await ownerToken(), name: Tool.CreateBox, args: box });
}

async function rememberIn({ box, title, text }: { box: string; title: string; text: string }): Promise<string> {
  const response = await callTool({
    token: await ownerToken(),
    name: Tool.Remember,
    args: { text, sourceType: 'note', title, model: 'test', box, domain: Domain.Home, sensitivity: Sensitivity.Personal },
  });
  return (toolContent(response) as { sourceId: string }).sourceId;
}

function handoffArgs({ attachedSourceIds, box = HOME_BOX.slug }: { attachedSourceIds: string[]; box?: string }) {
  return {
    title: 'Plan the summer trip',
    goal: 'Book the flights for the summer trip',
    currentState: 'The dates are fixed and the hotel is open',
    decisions: ['Keep the budget'],
    nextSteps: ['Compare two flight options'],
    openQuestions: ['Which airport is closer?'],
    sourceIds: [],
    attachedSourceIds,
    model: HANDOFF_MODEL,
    box,
    domain: Domain.Home,
    sensitivity: Sensitivity.Personal,
  };
}

async function writeHandoff({ attachedSourceIds, box }: { attachedSourceIds: string[]; box?: string }): Promise<number> {
  const response = await callTool({ token: await ownerToken(), name: Tool.Handoff, args: handoffArgs({ attachedSourceIds, box }) });
  return (toolContent(response) as Handoff).handoffId;
}

async function resume({ token, handoffId }: { token: string; handoffId: number }): Promise<Resumed> {
  return toolContent(await callTool({ token, name: Tool.ResumeHandoff, args: { handoffId, model: OTHER_MODEL } })) as Resumed;
}

describe('handoff attachments', () => {
  it('handoff with two attachments resumes them with title and box', async () => {
    await ensureBox(HOME_BOX);
    const contractId = await rememberIn({ box: HOME_BOX.slug, title: 'Lease draft', text: 'Lease draft with the new rent table' });
    const receiptId = await rememberIn({ box: HOME_BOX.slug, title: 'Rent receipt', text: 'Rent receipt for March, paid on time' });
    const handoffId = await writeHandoff({ attachedSourceIds: [contractId, receiptId] });
    const resumed = await resume({ token: await ownerToken(), handoffId });
    expect(resumed.attachments.map((attachment) => attachment.sourceId).sort()).toEqual([contractId, receiptId].sort());
    expect(resumed.attachments).toContainEqual({ sourceId: contractId, title: 'Lease draft', box: HOME_BOX.slug });
    expect(resumed.hiddenAttachmentCount).toBe(0);
  });

  it('an intake repeated for the same file returns the same sourceId, and the handoff attaches that one id', async () => {
    await ensureBox(HOME_BOX);
    const firstId = await rememberIn({ box: HOME_BOX.slug, title: 'Utility bill', text: 'Electricity bill for April' });
    const repeatedId = await rememberIn({ box: HOME_BOX.slug, title: 'Utility bill', text: 'Electricity bill for April' });
    expect(repeatedId).toBe(firstId);
    const handoffId = await writeHandoff({ attachedSourceIds: [repeatedId] });
    const resumed = await resume({ token: await ownerToken(), handoffId });
    expect(resumed.attachments.map((attachment) => attachment.sourceId)).toEqual([firstId]);
  });

  it('a second connection resuming the handoff sees the attachments', async () => {
    await ensureBox(HOME_BOX);
    const sourceId = await rememberIn({ box: HOME_BOX.slug, title: 'Shared plan', text: 'Plan for the summer trip' });
    const handoffId = await writeHandoff({ attachedSourceIds: [sourceId] });
    const resumed = await resume({ token: await mentorToken(), handoffId });
    expect(resumed.attachments).toEqual([{ sourceId, title: 'Shared plan', box: HOME_BOX.slug }]);
  });

  it('an attachment that the reading connection cannot see is hidden and counted', async () => {
    await ensureBox(HOME_BOX);
    await ensureBox(VAULT_BOX);
    const sourceId = await rememberIn({ box: HOME_BOX.slug, title: 'Passport scan', text: 'Passport copy for the trip' });
    const handoffId = await writeHandoff({ attachedSourceIds: [sourceId] });
    await callTool({ token: await ownerToken(), name: Tool.MoveSources, args: { sourceIds: [sourceId], toBox: VAULT_BOX.slug } });
    const resumed = await resume({ token: await mentorToken(), handoffId });
    expect(resumed.attachments).toEqual([]);
    expect(resumed.hiddenAttachmentCount).toBe(1);
    expect(JSON.stringify(resumed)).not.toContain('Passport scan');
  });

  it('an attachment that does not exist is refused and nothing is stored', async () => {
    await ensureBox(HOME_BOX);
    const response = await callTool({
      token: await ownerToken(),
      name: Tool.Handoff,
      args: handoffArgs({ attachedSourceIds: ['missing-source-id'] }),
    });
    expect(toolError(response)).toContain('Source missing-source-id not found');
  });

  it('an attachment from another box is refused with the box it is in', async () => {
    await ensureBox(HOME_BOX);
    await ensureBox(VAULT_BOX);
    const sourceId = await rememberIn({ box: VAULT_BOX.slug, title: 'Vault note', text: 'Note stored in the vault' });
    const response = await callTool({
      token: await ownerToken(),
      name: Tool.Handoff,
      args: handoffArgs({ attachedSourceIds: [sourceId] }),
    });
    expect(toolError(response)).toContain(`Source ${sourceId} is in box ${VAULT_BOX.slug}, not ${HOME_BOX.slug}`);
  });

  it('a repeated id in the attachment list is refused', async () => {
    await ensureBox(HOME_BOX);
    const sourceId = await rememberIn({ box: HOME_BOX.slug, title: 'Twice', text: 'Listed twice' });
    const response = await callTool({
      token: await ownerToken(),
      name: Tool.Handoff,
      args: handoffArgs({ attachedSourceIds: [sourceId, sourceId] }),
    });
    expect(toolError(response)).toContain(`Source ${sourceId} is listed twice`);
  });
});
