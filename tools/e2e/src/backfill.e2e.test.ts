import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  AgentRole,
  Domain,
  MediaType,
  QUESTION_MAX_LENGTH,
  SOURCE_BACKFILL_SOURCES_PER_ALARM,
  Sensitivity,
  Tool,
  VectorLegStatus,
} from '@akasha/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { enrollPasskey, openBrowser, type SignedInBrowser } from './browser';
import { DIRECTORY_PREFIX, POLL_INTERVAL_MILLISECONDS } from './constants';
import { createInvite } from './invite';
import { contentOfCall } from './mcp-client';
import { connect, type Connection } from './oauth';
import { AiMode, migrateDatabase, startServer, type RunningServer } from './server';
import { e2ePorts } from './e2e-ports';

const BACKFILL_SOURCE_COUNT = SOURCE_BACKFILL_SOURCES_PER_ALARM + 2;
const BACKFILL_TIMEOUT_MILLISECONDS = 180 * 1000;
const BACKFILL_POLL_INTERVAL_MILLISECONDS = 2 * 1000;
const NO_LEXICAL_MATCH_TERM = 'zzqxvkw';
const CAREER = { slug: 'career', name: 'Career', domain: Domain.Work, sensitivity: Sensitivity.Personal };
const CLOUDFLARE_CREDENTIALS_PRESENT = process.env.CLOUDFLARE_ACCOUNT_ID !== undefined && process.env.CLOUDFLARE_API_TOKEN !== undefined;
const TOPICS = [
  'Guia de manutenção de bicicletas com troca de corrente e ajuste de freios',
  'Manutenção do motor de popa de um barco a vela antes da temporada',
  'Plano de treino de corrida para uma maratona com longões aos domingos',
  'Cultivo de tomates em vaso na varanda com rega por gotejamento',
  'Comparação de linguagens de programação tipadas e seus sistemas de módulos',
  'Roteiro de viagem a Lisboa com bairros, museus e restaurantes de bacalhau',
  'Cuidados com um gato idoso, incluindo dieta, vacinas e visitas ao veterinário',
  'Montagem de um teclado mecânico com switches lubrificados e keycaps de resina',
  'Orçamento mensal da casa com contas fixas, mercado e reserva de emergência',
  'Técnicas de aquarela para paisagens com céu em degradê e reflexos na água',
  'Protocolo de ensaio de uma banda de rock com setlist e passagem de som',
  'Instruções para soldar uma placa de circuito com estanho sem chumbo',
].slice(0, BACKFILL_SOURCE_COUNT);

const POLL_QUESTION = 'Quais fontes estao guardadas?';

type Remembered = { sourceId: string };
type SearchResult = { vectorLeg: VectorLegStatus; sources: { sourceId: string }[] };

const REMOTE_BINDING_ERROR = 'needs to be run remotely';

let directory: string;
let server: RunningServer;
let browser: SignedInBrowser;
let owner: Connection;
let sourceIds: string[] = [];

beforeAll(async () => {
  if (!CLOUDFLARE_CREDENTIALS_PRESENT) return;
  directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
  migrateDatabase({ directory, ports: e2ePorts });
  server = await startServer({ directory, ai: AiMode.Remote, ports: e2ePorts });
  browser = await openBrowser();
  await enrollPasskey({
    page: browser.page,
    inviteAddress: await createInvite({ directory, label: 'e2e backfill owner', ports: e2ePorts }),
  });
  owner = await connect({ page: browser.page, role: AgentRole.Owner, ports: e2ePorts });
  await contentOfCall({ token: owner.accessToken, name: Tool.CreateBox, args: CAREER, ports: e2ePorts });
  sourceIds = await TOPICS.reduce<Promise<string[]>>(async (previous, topic, index) => {
    const ids = await previous;
    const stored = await contentOfCall<Remembered>({
      token: owner.accessToken,
      name: Tool.Remember,
      args: {
        sourceType: MediaType.Note,
        title: `Tema ${index}`,
        model: 'e2e',
        text: topic,
        box: CAREER.slug,
        domain: CAREER.domain,
        sensitivity: CAREER.sensitivity,
      },
      ports: e2ePorts,
    });
    return [...ids, stored.sourceId];
  }, Promise.resolve([]));
}, 300_000);

afterAll(async () => {
  if (!CLOUDFLARE_CREDENTIALS_PRESENT) return;
  await browser?.browser.close();
  await server?.stop();
  await rm(directory, { recursive: true, force: true });
});

async function searchOf({ question }: { question: string }): Promise<SearchResult> {
  return contentOfCall<SearchResult>({
    token: owner.accessToken,
    name: Tool.Search,
    args: { terms: [NO_LEXICAL_MATCH_TERM], question, limit: BACKFILL_SOURCE_COUNT },
    ports: e2ePorts,
  });
}

describe.skipIf(!CLOUDFLARE_CREDENTIALS_PRESENT)('embedding backfill over several alarms, real Workers AI', () => {
  it(
    'embeds every source across the alarms and hybrid search finds each one by its topic',
    async () => {
      expect(sourceIds).toHaveLength(BACKFILL_SOURCE_COUNT);
      expect(POLL_QUESTION.length).toBeLessThanOrEqual(QUESTION_MAX_LENGTH);
      expect(TOPICS.every((topic) => topic.length <= QUESTION_MAX_LENGTH)).toBe(true);
      expect(BACKFILL_SOURCE_COUNT).toBeGreaterThan(SOURCE_BACKFILL_SOURCES_PER_ALARM);
      await vi.waitFor(
        async () => {
          const answer = await searchOf({ question: POLL_QUESTION });
          expect(answer.vectorLeg).toBe(VectorLegStatus.Available);
          const answered = answer.sources.map((source) => source.sourceId);
          expect(sourceIds.every((sourceId) => answered.includes(sourceId))).toBe(true);
        },
        { timeout: BACKFILL_TIMEOUT_MILLISECONDS, interval: BACKFILL_POLL_INTERVAL_MILLISECONDS },
      );
      expect(await readFile(server.logPath, 'utf8')).not.toContain(REMOTE_BINDING_ERROR);
      const topHits = await TOPICS.reduce<Promise<string[]>>(async (previous, topic) => {
        const hits = await previous;
        const answer = await searchOf({ question: topic });
        const [topHit] = answer.sources;
        if (topHit === undefined) throw new Error(`No hybrid result for: ${topic}`);
        return [...hits, topHit.sourceId];
      }, Promise.resolve([]));
      expect(topHits).toEqual(sourceIds);
    },
    BACKFILL_TIMEOUT_MILLISECONDS + POLL_INTERVAL_MILLISECONDS,
  );
});
