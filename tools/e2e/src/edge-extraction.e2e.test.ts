import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  EdgeConfidence,
  AgentRole,
  ChunkKind,
  ConnectionBoxMode,
  Domain,
  EdgeEligibility,
  EdgeRejectionReason,
  EdgeJobState,
  EdgeRerunScope,
  judgedKindCountsOf,
  KindVisibility,
  MediaType,
  RelationKind,
  Sensitivity,
  Tool,
  type EdgeIneligibility,
} from '@akasha/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { enrollPasskey, openBrowser, type SignedInBrowser } from './browser';
import { DIRECTORY_PREFIX, SERVER_ORIGIN } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect, type Connection } from './oauth';
import { ModelSchemaName, requestsNamedOf, startModelStub, type ModelStub } from './model-stub';
import { AiMode, migrateDatabase, startServer, type RunningServer } from './server';
import { e2ePorts } from './e2e-ports';

const FAKE_MODEL_KEY = 'e2e-openrouter-key';
const EXTRACTION_TIMEOUT_MILLISECONDS = 120 * 1000;
const EXTRACTION_POLL_INTERVAL_MILLISECONDS = 2 * 1000;
const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const COLLEAGUES_TEXT = 'Marta trabalha com João na empresa Atlas desde 2024, e os dois coordenam a equipe de produto da casa.';
const OTHER_TEXT = 'Rafael é cliente da padaria do bairro há anos e compra pão todas as manhãs na mesma esquina.';
const COLLEAGUES_EDGE = {
  from: 'Marta',
  relation: RelationKind.WorksWith,
  label: RelationKind.WorksWith,
  to: 'João',
  evidence: 'Marta trabalha com João',
  validFrom: null,
  confidence: EdgeConfidence.Implied,
};
const OTHER_EDGE = {
  from: 'Rafael',
  relation: RelationKind.ClientOf,
  label: RelationKind.ClientOf,
  to: 'padaria do bairro',
  evidence: 'Rafael é cliente da padaria do bairro',
  validFrom: null,
  confidence: EdgeConfidence.Implied,
};

type Remembered = { sourceId: string; alreadyRegistered: boolean };
type BriefOutcome = { pending: { proposedRelationships: number } };
type ExtractionOutcome = { edgeExtraction: { countByState: Record<EdgeJobState, number>; spendTodayUsd: number } };
const MEDIA_NOTE_TEXT = 'Nota de carreira sobre a reunião de planejamento da equipe de produto.';
const MEDIA_TEXT = 'Rafael é cliente da Atlas desde 2025 e assinou a renovação da parceria em dezembro.';
const MEDIA_EDGE = {
  from: 'Rafael',
  relation: RelationKind.ClientOf,
  label: RelationKind.ClientOf,
  to: 'Atlas',
  evidence: 'Rafael é cliente da Atlas',
  validFrom: null,
  confidence: EdgeConfidence.Implied,
};
const REFUSED_TEXT = 'Marta coordena a equipe de produto e participa da reunião de planejamento da empresa Atlas.';
const REFUSED_EDGE = {
  from: 'Marta',
  relation: RelationKind.WorksWith,
  label: RelationKind.WorksWith,
  to: 'Atlas',
  evidence: 'Marta lidera a empresa Atlas',
  validFrom: null,
  confidence: EdgeConfidence.Implied,
};
const TWO_WINDOW_TEXT = 'Marta trabalha com João na empresa Atlas. Rafael é cliente da padaria do bairro. '.repeat(400);
const WINDOW_FILLER = 'Texto de apoio sem nomes próprios. ';
const FIRST_MARKER = 'MARCADOR-UM';
const SECOND_MARKER = 'MARCADOR-DOIS';
const THIRD_MARKER = 'MARCADOR-TRES';
const FIRST_WINDOW_EDGE = {
  from: 'Marta',
  relation: RelationKind.WorksWith,
  label: RelationKind.WorksWith,
  to: 'Atlas',
  evidence: 'Marta trabalha com João na empresa Atlas',
  validFrom: null,
  confidence: EdgeConfidence.Implied,
};
const RETRIED_WINDOW_EDGE = {
  from: 'João',
  relation: RelationKind.WorksWith,
  label: RelationKind.WorksWith,
  to: 'Atlas',
  evidence: 'Marta trabalha com João na empresa Atlas',
  validFrom: null,
  confidence: EdgeConfidence.Implied,
};
const THIRD_WINDOW_EDGE = {
  from: 'Paulo',
  relation: RelationKind.WorksWith,
  label: RelationKind.WorksWith,
  to: 'Atlas',
  evidence: 'Paulo trabalha na empresa Atlas',
  validFrom: null,
  confidence: EdgeConfidence.Implied,
};
const MARKED_FIRST_WINDOW_EDGE = {
  from: 'Carolina',
  relation: RelationKind.WorksWith,
  label: RelationKind.WorksWith,
  to: 'Atlas',
  evidence: 'Carolina trabalha na empresa Atlas',
  validFrom: null,
  confidence: EdgeConfidence.Implied,
};
const SECOND_WINDOW_EDGE = {
  from: 'Beatriz',
  relation: RelationKind.WorksWith,
  label: RelationKind.WorksWith,
  to: 'Atlas',
  evidence: 'Beatriz trabalha na empresa Atlas',
  validFrom: null,
  confidence: EdgeConfidence.Implied,
};
const THREE_WINDOW_TEXT = [
  `${FIRST_MARKER} ${MARKED_FIRST_WINDOW_EDGE.evidence}. ${WINDOW_FILLER.repeat(1000)}`,
  `${SECOND_MARKER} ${SECOND_WINDOW_EDGE.evidence}. ${WINDOW_FILLER.repeat(900)}`,
  `${THIRD_MARKER} ${THIRD_WINDOW_EDGE.evidence}. ${WINDOW_FILLER.repeat(300)}`,
].join('');
const MEDIA_MIME = 'text/plain';
const MEDIA_REFERENCE = 'edge-media-note';
const ORIGINAL_DATE = '2026-03-04';
const BACKLOG_LIMIT = 10;

const NO_INELIGIBLE: Record<EdgeIneligibility, number> = {
  [EdgeEligibility.EmptyText]: 0,
  [EdgeEligibility.AboveCeiling]: 0,
};
const NO_REJECTED: Record<EdgeRejectionReason, number> = {
  [EdgeRejectionReason.From]: 0,
  [EdgeRejectionReason.Relation]: 0,
  [EdgeRejectionReason.Label]: 0,
  [EdgeRejectionReason.To]: 0,
  [EdgeRejectionReason.Evidence]: 0,
  [EdgeRejectionReason.ValidFrom]: 0,
  [EdgeRejectionReason.Confidence]: 0,
  [EdgeRejectionReason.Unreadable]: 0,
  [EdgeRejectionReason.Ungrounded]: 0,
  [EdgeRejectionReason.Placeholder]: 0,
  [EdgeRejectionReason.SelfLink]: 0,
};
const NO_JUDGED_KINDS = judgedKindCountsOf({ tallies: [], ignoredKinds: [] });

type BacklogOutcome = {
  enqueued: number;
  alreadyQueued: number;
  ineligible: number;
  ineligibleByReason: Record<EdgeIneligibility, number>;
  rejectedByReason: Record<EdgeRejectionReason, number>;
  remaining: number;
  byJudgedKind: Record<ChunkKind, Record<KindVisibility, number>>;
};

let directory: string;
let server: RunningServer;
let stub: ModelStub;
let browser: SignedInBrowser;
let owner: Connection;

async function rememberOf({ text }: { text: string }): Promise<Remembered> {
  return contentOfCall<Remembered>({
    token: owner.accessToken,
    name: Tool.Remember,
    args: {
      sourceType: MediaType.Note,
      title: 'Nota de carreira',
      model: 'e2e',
      text,
      box: CAREER.slug,
      domain: CAREER.domain,
      sensitivity: CAREER.sensitivity,
    },
    ports: e2ePorts,
  });
}

async function failedJobCountOf(): Promise<number> {
  const status = await contentOfCall<{ edgeExtraction: { countByState: Record<EdgeJobState, number> } }>({
    token: owner.accessToken,
    name: Tool.ExtractionStatus,
    args: {},
    ports: e2ePorts,
  });
  return status.edgeExtraction.countByState[EdgeJobState.Failed];
}

async function proposedRelationshipsOf(): Promise<number> {
  const brief = await contentOfCall<BriefOutcome>({ token: owner.accessToken, name: Tool.Brief, args: {}, ports: e2ePorts });
  return brief.pending.proposedRelationships;
}

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  migrateDatabase({ directory, ports: e2ePorts });
  stub = await startModelStub({ edges: [COLLEAGUES_EDGE], kind: ChunkKind.Conversation });
  server = await startServer({
    directory,
    variables: { OPENROUTER_API_KEY: FAKE_MODEL_KEY, OPENROUTER_BASE_URL: stub.baseUrl },
    ai: AiMode.Local,
    ports: e2ePorts,
  });
  browser = await openBrowser();
  await enrollPasskey({ page: browser.page, inviteAddress: await createInvite({ directory, label: 'e2e edge owner', ports: e2ePorts }) });
  owner = await connect({ page: browser.page, role: AgentRole.Owner, ports: e2ePorts });
  await contentOfCall({ token: owner.accessToken, name: Tool.SetConnectionBoxes, args: { mode: ConnectionBoxMode.All }, ports: e2ePorts });
  await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: CAREER, ports: e2ePorts });
}, 300_000);

afterAll(async () => {
  await browser?.browser.close();
  await server?.stop();
  await stub?.stop();
  await rm(directory, { recursive: true, force: true });
});

describe('edge extraction with a stubbed model', () => {
  it('extracts a remembered text once in the background and proposes the grounded relationship', async () => {
    const remembered = await rememberOf({ text: COLLEAGUES_TEXT });
    expect(remembered.alreadyRegistered).toBe(false);
    await vi.waitFor(
      async () => {
        expect(await proposedRelationshipsOf()).toBe(1);
      },
      { timeout: EXTRACTION_TIMEOUT_MILLISECONDS, interval: EXTRACTION_POLL_INTERVAL_MILLISECONDS },
    );
    const extractions = requestsNamedOf({ stub, schemaName: ModelSchemaName.Chunk });
    expect(extractions).toHaveLength(1);
    expect(extractions[0]?.authorization).toBe(`Bearer ${FAKE_MODEL_KEY}`);
    expect(extractions[0]?.body).toContain('Marta trabalha com João');
    const extraction = await contentOfCall<ExtractionOutcome>({
      token: owner.accessToken,
      name: Tool.ExtractionStatus,
      args: { offset: 0 },
      ports: e2ePorts,
    });
    expect(extraction.edgeExtraction.countByState[EdgeJobState.Done]).toBe(1);
    expect(extraction.edgeExtraction.spendTodayUsd).toBeGreaterThan(0);
  });

  it('never extracts the same text twice: a second remember and the backlog queue nothing', async () => {
    const again = await rememberOf({ text: COLLEAGUES_TEXT });
    expect(again.alreadyRegistered).toBe(true);
    const backlog = await contentOfCall<BacklogOutcome>({
      token: owner.accessToken,
      name: Tool.EdgeExtractionBacklog,
      args: { limit: BACKLOG_LIMIT },
      ports: e2ePorts,
    });
    expect(backlog).toEqual({
      enqueued: 0,
      alreadyQueued: 1,
      ineligible: 0,
      ineligibleByReason: NO_INELIGIBLE,
      rejectedByReason: NO_REJECTED,
      remaining: 0,
      byJudgedKind: { ...NO_JUDGED_KINDS, [ChunkKind.Conversation]: { [KindVisibility.Visible]: 1, [KindVisibility.Ignored]: 0 } },
    });
    expect(await proposedRelationshipsOf()).toBe(1);
    expect(requestsNamedOf({ stub, schemaName: ModelSchemaName.Chunk })).toHaveLength(1);
  });

  it('extracts a different text once more', async () => {
    stub.answer({ edges: [OTHER_EDGE], kind: ChunkKind.Conversation });
    const remembered = await rememberOf({ text: OTHER_TEXT });
    expect(remembered.alreadyRegistered).toBe(false);
    await vi.waitFor(
      async () => {
        expect(await proposedRelationshipsOf()).toBe(2);
      },
      { timeout: EXTRACTION_TIMEOUT_MILLISECONDS, interval: EXTRACTION_POLL_INTERVAL_MILLISECONDS },
    );
    expect(requestsNamedOf({ stub, schemaName: ModelSchemaName.Chunk })).toHaveLength(2);
  });

  it(
    'extracts once more when media text is attached to a source whose edges already ran',
    async () => {
      const extractionsBefore = requestsNamedOf({ stub, schemaName: ModelSchemaName.Chunk }).length;
      stub.answer({ edges: [MEDIA_EDGE], kind: ChunkKind.Conversation });
      await contentOfCall({
        token: owner.accessToken,
        name: Tool.ImportSources,
        args: {
          items: [
            {
              externalReference: MEDIA_REFERENCE,
              originalDate: ORIGINAL_DATE,
              box: CAREER.slug,
              sourceType: MediaType.Note,
              title: 'Nota de carreira com anexo',
              text: MEDIA_NOTE_TEXT,
              model: 'e2e',
              media: [],
            },
          ],
        },
        ports: e2ePorts,
      });
      await vi.waitFor(
        () => {
          expect(requestsNamedOf({ stub, schemaName: ModelSchemaName.Chunk })).toHaveLength(extractionsBefore + 1);
        },
        { timeout: EXTRACTION_TIMEOUT_MILLISECONDS, interval: EXTRACTION_POLL_INTERVAL_MILLISECONDS },
      );
      const bytes = new TextEncoder().encode(MEDIA_TEXT);
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      const stored = await fetch(`${SERVER_ORIGIN}/mcp/media/${sha256}`, {
        method: 'PUT',
        headers: { authorization: `Bearer ${owner.accessToken}`, 'content-type': MEDIA_MIME },
        body: bytes,
      });
      expect(stored.status).toBe(200);
      await contentOfCall({
        token: owner.accessToken,
        name: Tool.AttachMedia,
        args: { attachments: [{ externalReference: MEDIA_REFERENCE, sha256s: [sha256] }] },
        ports: e2ePorts,
      });
      await vi.waitFor(
        () => {
          const extractions = requestsNamedOf({ stub, schemaName: ModelSchemaName.Chunk });
          expect(extractions.some((request) => request.body.includes(MEDIA_TEXT))).toBe(true);
        },
        { timeout: EXTRACTION_TIMEOUT_MILLISECONDS, interval: EXTRACTION_POLL_INTERVAL_MILLISECONDS },
      );
      const backlog = await contentOfCall<BacklogOutcome>({
        token: owner.accessToken,
        name: Tool.EdgeExtractionBacklog,
        args: { limit: BACKLOG_LIMIT },
        ports: e2ePorts,
      });
      expect(backlog.enqueued).toBe(0);
    },
    EXTRACTION_TIMEOUT_MILLISECONDS * 3,
  );

  it(
    'counts the edges the server refused by reason on the backlog',
    async () => {
      stub.answer({ edges: [REFUSED_EDGE], kind: ChunkKind.Conversation });
      await rememberOf({ text: REFUSED_TEXT });
      await vi.waitFor(
        async () => {
          const backlog = await contentOfCall<BacklogOutcome>({
            token: owner.accessToken,
            name: Tool.EdgeExtractionBacklog,
            args: { limit: BACKLOG_LIMIT },
            ports: e2ePorts,
          });
          expect(backlog.rejectedByReason).toEqual({ ...NO_REJECTED, [EdgeRejectionReason.Ungrounded]: 1 });
        },
        { timeout: EXTRACTION_TIMEOUT_MILLISECONDS, interval: EXTRACTION_POLL_INTERVAL_MILLISECONDS },
      );
    },
    EXTRACTION_TIMEOUT_MILLISECONDS,
  );

  it(
    'after a failed job, the rerun of the failed scope judges again only the window that got no edge, and keeps the edge of the other',
    async () => {
      const proposedBefore = await proposedRelationshipsOf();
      const failedBefore = await failedJobCountOf();
      const chunkRequestsBefore = requestsNamedOf({ stub, schemaName: ModelSchemaName.Chunk }).length;
      stub.answer({ edges: [], kind: ChunkKind.Conversation });
      stub.respondTo({ marker: FIRST_MARKER, answer: { edges: [MARKED_FIRST_WINDOW_EDGE], kind: ChunkKind.Conversation } });
      stub.respondTo({ marker: SECOND_MARKER, answer: { edges: [], kind: ChunkKind.Conversation } });
      stub.respondTo({ marker: THIRD_MARKER, answer: null });
      await rememberOf({ text: THREE_WINDOW_TEXT });
      await vi.waitFor(
        async () => {
          expect(await failedJobCountOf()).toBe(failedBefore + 1);
        },
        { timeout: EXTRACTION_TIMEOUT_MILLISECONDS, interval: EXTRACTION_POLL_INTERVAL_MILLISECONDS },
      );
      stub.respondTo({ marker: SECOND_MARKER, answer: { edges: [SECOND_WINDOW_EDGE], kind: ChunkKind.Conversation } });
      stub.respondTo({ marker: THIRD_MARKER, answer: { edges: [THIRD_WINDOW_EDGE], kind: ChunkKind.Conversation } });
      const rerun = await contentOfCall<{ queued: number; chunksCleared: number }>({
        token: owner.accessToken,
        name: Tool.EdgeExtractionRerun,
        args: { scope: EdgeRerunScope.Failed, limit: BACKLOG_LIMIT },
        ports: e2ePorts,
      });
      expect(rerun).toEqual({ queued: 1, chunksCleared: 1 });
      await vi.waitFor(
        async () => {
          expect(await proposedRelationshipsOf()).toBe(proposedBefore + 3);
        },
        { timeout: EXTRACTION_TIMEOUT_MILLISECONDS, interval: EXTRACTION_POLL_INTERVAL_MILLISECONDS },
      );
      const chunkRequests = requestsNamedOf({ stub, schemaName: ModelSchemaName.Chunk });
      expect(chunkRequests).toHaveLength(chunkRequestsBefore + 5);
      expect(chunkRequests.filter((request) => request.body.includes(FIRST_MARKER))).toHaveLength(1);
    },
    EXTRACTION_TIMEOUT_MILLISECONDS * 3,
  );

  it(
    'keeps the edges of the window that extracted before a refused window, so the retry adds the other edge beside them',
    async () => {
      const proposedBefore = await proposedRelationshipsOf();
      const chunkRequestsBefore = requestsNamedOf({ stub, schemaName: ModelSchemaName.Chunk }).length;
      stub.answer({ edges: [FIRST_WINDOW_EDGE], kind: ChunkKind.Conversation });
      stub.refuseNextChunks({ count: 1 });
      await rememberOf({ text: TWO_WINDOW_TEXT });
      await vi.waitFor(
        () => {
          expect(requestsNamedOf({ stub, schemaName: ModelSchemaName.Chunk })).toHaveLength(chunkRequestsBefore + 2);
        },
        { timeout: EXTRACTION_TIMEOUT_MILLISECONDS, interval: EXTRACTION_POLL_INTERVAL_MILLISECONDS },
      );
      stub.answer({ edges: [RETRIED_WINDOW_EDGE], kind: ChunkKind.Conversation });
      await vi.waitFor(
        async () => {
          expect(await proposedRelationshipsOf()).toBe(proposedBefore + 2);
        },
        { timeout: EXTRACTION_TIMEOUT_MILLISECONDS, interval: EXTRACTION_POLL_INTERVAL_MILLISECONDS },
      );
    },
    EXTRACTION_TIMEOUT_MILLISECONDS * 3,
  );
});
