import { testEnvironment, testWorker } from './adapters/test-worker';
import { AgentRole, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { directoryStoreOf } from '../src/adapters/d1-directory-store';
import { approvalRoute } from './approval-client';
import { callTool, fetchFromNewAddress, obtainToken, toolContent, ORIGIN_ADDRESS } from './client';
import { inviteUrl, seedOpenInvite } from './invite-client';
import { primaryOwner } from './owners';

const PORTUGUESE_ACCEPT_LANGUAGE = 'pt-BR,pt;q=0.9';
const FRENCH_ACCEPT_LANGUAGE = 'fr-FR,fr;q=0.9';
const FALLBACK_ATTRIBUTE = 'data-text-fallback="no-text-for-locale"';
const ENGLISH_LANG = '<html lang="en-US"';
const UNKNOWN_APPROVAL_ID_LENGTH = 43;

describe('the invite page language', () => {
  it('reads the browser language and serves the Portuguese text with no fallback', async () => {
    const { token } = await seedOpenInvite({ ownerId: null });
    const response = await testWorker.fetch(inviteUrl({ token, step: '' }), { headers: { 'accept-language': PORTUGUESE_ACCEPT_LANGUAGE } });
    const page = await response.text();
    expect(page).toContain('<html lang="pt-BR">');
    expect(page).toContain('<title>Crie sua chave de acesso</title>');
  });

  it('declares en-US and records the no-text fallback for a language with no catalogue', async () => {
    const { token } = await seedOpenInvite({ ownerId: null });
    const response = await testWorker.fetch(inviteUrl({ token, step: '' }), { headers: { 'accept-language': FRENCH_ACCEPT_LANGUAGE } });
    const page = await response.text();
    expect(page).toContain(`${ENGLISH_LANG} ${FALLBACK_ATTRIBUTE}>`);
    expect(page).toContain('<title>Create your passkey</title>');
  });
});

describe('the invalid invite page language', () => {
  it('serves the Portuguese title and body for an unknown invite', async () => {
    const response = await testWorker.fetch(inviteUrl({ token: 'unknown-invite-token', step: '' }), {
      headers: { 'accept-language': PORTUGUESE_ACCEPT_LANGUAGE },
    });
    const page = await response.text();
    expect(response.status).toBe(404);
    expect(page).toContain('<title>Convite inválido</title>');
    expect(page).toContain('Este link de convite não é válido.');
  });
});

describe('the invalid approval page language', () => {
  it('serves the Portuguese title and body for an unknown approval', async () => {
    const response = await fetchFromNewAddress({
      url: approvalRoute({ id: 'a'.repeat(UNKNOWN_APPROVAL_ID_LENGTH), step: '' }),
      init: { headers: { 'accept-language': PORTUGUESE_ACCEPT_LANGUAGE } },
    });
    const page = await response.text();
    expect(response.status).toBe(404);
    expect(page).toContain('<title>Aprovação inválida</title>');
    expect(page).toContain('Este link de aprovação não é válido.');
  });
});

describe('the approval page language', () => {
  it('uses the owner stored locale: a Portuguese owner gets the Portuguese text', async () => {
    await directoryStoreOf({ directory: testEnvironment.DIRECTORY }).setOwnerLocale({
      ownerId: primaryOwner().ownerId,
      locale: 'pt-BR',
      timeZone: 'America/Sao_Paulo',
    });
    const id = await pendingApprovalId();
    const page = await (await fetchFromNewAddress({ url: approvalRoute({ id, step: '' }) })).text();
    expect(page).toContain('<html lang="pt-BR">');
    expect(page).toContain('<title>Aprovar acesso à caixa</title>');
    expect(page).toContain('Aprovar com sua chave de acesso');
    expect(page).toContain('A aprovação foi recusada.');
    expect(page).toContain('<h1>Acesso atualizado</h1>');
  });

  it('uses the owner stored locale: a French owner gets the no-text fallback', async () => {
    await directoryStoreOf({ directory: testEnvironment.DIRECTORY }).setOwnerLocale({
      ownerId: primaryOwner().ownerId,
      locale: 'fr-FR',
      timeZone: 'Europe/Paris',
    });
    const id = await pendingApprovalId();
    const page = await (await fetchFromNewAddress({ url: approvalRoute({ id, step: '' }) })).text();
    expect(page).toContain(`${ENGLISH_LANG} ${FALLBACK_ATTRIBUTE}>`);
  });

  it('uses the owner stored locale: an en-US owner gets no fallback', async () => {
    await directoryStoreOf({ directory: testEnvironment.DIRECTORY }).setOwnerLocale({
      ownerId: primaryOwner().ownerId,
      locale: 'en-US',
      timeZone: 'UTC',
    });
    const id = await pendingApprovalId();
    const page = await (await fetchFromNewAddress({ url: approvalRoute({ id, step: '' }) })).text();
    expect(page).toContain(`${ENGLISH_LANG}>`);
    expect(page).not.toContain('data-text-fallback');
  });
});

async function pendingApprovalId(): Promise<string> {
  const { access_token: token } = await obtainToken({ owner: primaryOwner(), role: AgentRole.Owner });
  const { approval_url: approvalUrl } = toolContent(await callTool({ token, name: Tool.SetConnectionBoxes, args: { mode: 'all' } })) as {
    approval_url: string;
  };
  expect(approvalUrl.startsWith(ORIGIN_ADDRESS)).toBe(true);
  return approvalUrl.slice(approvalUrl.lastIndexOf('/') + 1);
}
