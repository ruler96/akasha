import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AgentRole,
  ConnectionBoxMode,
  Divergence,
  Domain,
  HTTP_TOO_MANY_REQUESTS_STATUS_CODE,
  MediaType,
  Sensitivity,
  Tool,
  VERIFIER_MAX_PAID_CALLS,
} from '@akasha/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { enrollPasskey, openBrowser, type SignedInBrowser } from './browser';
import { DIRECTORY_PREFIX } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect, type Connection } from './oauth';
import { startVerifierStub, type VerifierStub } from './verifier-stub';
import { migrateDatabase, AiMode, startServer, type RunningServer } from './server';
import { e2ePorts } from './e2e-ports';

const STUB_KEY = 'e2e-stub-key';
const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const MEMO_TEXT = 'Roadmap memo\nPending: send the synthetic roadmap to Marta';
const VERIFY_BATCH = { maxSources: 5 };
const REFUSED_STATUS_CODE = 400;
const CAP_BILLED_INPUT_TOKENS = 1_000_000_000;
const CAP_MEMO_TEXT = 'Cap memo\nPending: send the synthetic cap check to Marta';
const RETRY_MEMO_TEXT = 'Retry memo\nPending: send the synthetic retry check to Marta';
const REFUSED_MEMO_TEXT = 'Refused memo\nPending: send the synthetic refusal check to Marta';
const EXHAUSTED_MEMO_TEXT = 'Exhausted memo\nPending: send the synthetic exhaustion check to Marta';

type Remembered = { sourceId: string; divergences: string[] };
type VerifyOutcome = { verified: number; unavailable: number };

let directory: string;
let server: RunningServer;
let stub: VerifierStub;
let browser: SignedInBrowser;
let owner: Connection;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  stub = await startVerifierStub();
  migrateDatabase({ directory, ports: e2ePorts });
  server = await startServer({
    directory,
    variables: { TYPESAFE_API_KEY: STUB_KEY, JEV_SYSTEM_ONE_URL: stub.url },
    ai: AiMode.Local,
    ports: e2ePorts,
  });
  browser = await openBrowser();
  await enrollPasskey({
    page: browser.page,
    inviteAddress: await createInvite({ directory, label: 'e2e verifier transport', ports: e2ePorts }),
  });
  owner = await connect({ page: browser.page, role: AgentRole.Owner, ports: e2ePorts });
  await contentOfCall({ token: owner.accessToken, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.All }, ports: e2ePorts });
  await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: CAREER, ports: e2ePorts });
});

afterAll(async () => {
  await browser.browser.close();
  await server.stop();
  await stub.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('Verifier through the injected transport pointed at a local stub', () => {
  it('sends the verification to the stub with the configured key and stores it verified', async () => {
    const stored = await contentOfCall<Remembered>({
      token: owner.accessToken,
      name: Tool.Remember,
      args: {
        sourceType: MediaType.Note,
        title: 'Career memo',
        model: 'e2e',
        text: MEMO_TEXT,
        box: CAREER.slug,
        domain: CAREER.domain,
        sensitivity: CAREER.sensitivity,
      },
      ports: e2ePorts,
    });
    expect(stored.divergences).not.toContain(Divergence.VerifierUnavailable);
    expect(stub.requests.length).toBeGreaterThanOrEqual(1);
    expect(stub.requests[0]?.authorization).toBe(`Bearer ${STUB_KEY}`);
  });

  it('leaves no source unavailable to verify while the stub answers', async () => {
    const outcome = await contentOfCall<VerifyOutcome>({
      token: owner.accessToken,
      name: Tool.VerifySources,
      args: VERIFY_BATCH,
      ports: e2ePorts,
    });
    expect(outcome.unavailable).toBe(0);
  });

  it('retries a rate limited verification and stores it verified when a later attempt answers', async () => {
    const requestsBefore = stub.requests.length;
    stub.script({ statuses: [HTTP_TOO_MANY_REQUESTS_STATUS_CODE] });
    const stored = await rememberMemo({ text: RETRY_MEMO_TEXT });
    expect(stored.divergences).not.toContain(Divergence.VerifierUnavailable);
    expect(stub.requests.length - requestsBefore).toBe(2);
  });

  it('stops after the bounded attempts and stores the source unverified when every attempt is rate limited', async () => {
    const requestsBefore = stub.requests.length;
    stub.script({ statuses: Array(VERIFIER_MAX_PAID_CALLS).fill(HTTP_TOO_MANY_REQUESTS_STATUS_CODE) });
    const stored = await rememberMemo({ text: EXHAUSTED_MEMO_TEXT });
    expect(stored.divergences).toContain(Divergence.VerifierUnavailable);
    expect(stub.requests.length - requestsBefore).toBe(VERIFIER_MAX_PAID_CALLS);
  });

  it('spends one paid call on a refused request and one on each transient retry, then stops at the budget', async () => {
    const requestsBefore = stub.requests.length;
    stub.script({
      statuses: [REFUSED_STATUS_CODE, HTTP_TOO_MANY_REQUESTS_STATUS_CODE, HTTP_TOO_MANY_REQUESTS_STATUS_CODE],
    });
    const stored = await rememberMemo({ text: REFUSED_MEMO_TEXT });
    expect(stored.divergences).toContain(Divergence.VerifierUnavailable);
    expect(stub.requests.length - requestsBefore).toBe(VERIFIER_MAX_PAID_CALLS);
  });

  it('retries a rate limited verify_sources call and verifies the stored sources', async () => {
    const requestsBefore = stub.requests.length;
    stub.script({ statuses: [HTTP_TOO_MANY_REQUESTS_STATUS_CODE] });
    const outcome = await contentOfCall<VerifyOutcome>({
      token: owner.accessToken,
      name: Tool.VerifySources,
      args: VERIFY_BATCH,
      ports: e2ePorts,
    });
    expect(outcome.verified).toBeGreaterThanOrEqual(1);
    expect(outcome.unavailable).toBe(0);
    expect(stub.requests.length - requestsBefore).toBe(outcome.verified + 1);
  });

  it('stops calling TypeSafe once one answer has spent the daily cap, and stores the source unverified', async () => {
    stub.billInputTokens({ tokens: CAP_BILLED_INPUT_TOKENS });
    const firstStored = await rememberMemo({ text: CAP_MEMO_TEXT });
    expect(firstStored.divergences).not.toContain(Divergence.VerifierUnavailable);
    const requestsBefore = stub.requests.length;
    const secondStored = await rememberMemo({ text: `${CAP_MEMO_TEXT} again` });
    expect(secondStored.divergences).toContain(Divergence.VerifierUnavailable);
    expect(stub.requests.length - requestsBefore).toBe(0);
  });

  async function rememberMemo({ text }: { text: string }): Promise<Remembered> {
    return contentOfCall<Remembered>({
      token: owner.accessToken,
      name: Tool.Remember,
      args: {
        sourceType: MediaType.Note,
        title: 'Retry memo',
        model: 'e2e',
        text,
        box: CAREER.slug,
        domain: CAREER.domain,
        sensitivity: CAREER.sensitivity,
      },
      ports: e2ePorts,
    });
  }
});
