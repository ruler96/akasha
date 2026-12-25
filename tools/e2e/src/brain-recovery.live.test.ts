import { randomUUID } from 'node:crypto';
import { Domain, MediaType, Sensitivity, Tool } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { contentOfCall } from './mcp-client';
import { e2ePorts } from './e2e-ports';

const RECOVERY_ROUTE = '/operator/brain-recovery';
const RECOVERY_REASON = 'e2e point-in-time recovery';
const RECOVERY_REQUESTED_BY = 'e2e';
const RECOVERY_TIMEOUT_MILLISECONDS = 120 * 1000;
const RUN_MARKER_BYTES = 8;

type LiveConfig = { origin: string; ownerToken: string; operatorToken: string; ownerId: string };
type Recovered = { ownerId: string; kind: string; bookmark: string };
type SearchResult = { sources: { sourceId: string }[] };
type Remembered = { sourceId: string };

function liveConfigOf({ env }: { env: NodeJS.ProcessEnv }): LiveConfig | null {
  const {
    AKASHA_LIVE_ORIGIN: origin,
    AKASHA_LIVE_OWNER_TOKEN: ownerToken,
    AKASHA_LIVE_OPERATOR_TOKEN: operatorToken,
    AKASHA_LIVE_OWNER_ID: ownerId,
  } = env;
  const isConfigured = origin !== undefined && ownerToken !== undefined && operatorToken !== undefined && ownerId !== undefined;
  if (!isConfigured) return null;
  return { origin, ownerToken, operatorToken, ownerId };
}

const LIVE = liveConfigOf({ env: process.env });

async function operatorPost<Shape>({ live, body }: { live: LiveConfig; body: Record<string, unknown> }): Promise<Shape> {
  const response = await fetch(`${live.origin}${RECOVERY_ROUTE}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${live.operatorToken}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Recovery route answered ${response.status}`);
  return (await response.json()) as Shape;
}

async function sourceCountOf({ live, term }: { live: LiveConfig; term: string }): Promise<number> {
  const result = await contentOfCall<SearchResult>({
    origin: live.origin,
    token: live.ownerToken,
    name: Tool.Search,
    args: { terms: [term] },
    ports: e2ePorts,
  });
  return result.sources.length;
}

async function rememberNote({ live, box, title, text }: { live: LiveConfig; box: string; title: string; text: string }): Promise<void> {
  await contentOfCall<Remembered>({
    origin: live.origin,
    token: live.ownerToken,
    name: Tool.Remember,
    args: {
      sourceType: MediaType.Note,
      title,
      model: 'e2e',
      text,
      box,
      domain: Domain.Home,
      sensitivity: Sensitivity.Personal,
    },
    ports: e2ePorts,
  });
}

describe.skipIf(LIVE === null)('brain point-in-time recovery, live prod', () => {
  it(
    'restores the brain to the bookmark taken before a later write',
    async () => {
      const live = LIVE;
      if (live === null) throw new Error('Live configuration is missing');
      const runMarker = randomUUID()
        .replaceAll('-', '')
        .slice(0, RUN_MARKER_BYTES * 2);
      const box = `recovery-${runMarker}`;
      const beforeTerm = `beforemark${runMarker}`;
      const afterTerm = `aftermark${runMarker}`;
      await contentOfCall({
        origin: live.origin,
        token: live.ownerToken,
        name: Tool.CreateBox,
        args: { slug: box, name: `Recovery ${runMarker}`, domain: Domain.Home, sensitivity: Sensitivity.Personal },
        ports: e2ePorts,
      });
      await rememberNote({ live, box, title: 'Before bookmark', text: `Nota antes do marcador ${beforeTerm}.` });
      const bookmarked = await operatorPost<Recovered>({
        live,
        body: { action: 'bookmark', ownerId: live.ownerId, reason: RECOVERY_REASON, requestedBy: RECOVERY_REQUESTED_BY },
      });
      await rememberNote({ live, box, title: 'After bookmark', text: `Nota depois do marcador ${afterTerm}.` });
      expect(await sourceCountOf({ live, term: afterTerm })).toBe(1);
      await operatorPost<Recovered>({
        live,
        body: {
          action: 'restore',
          ownerId: live.ownerId,
          bookmark: bookmarked.bookmark,
          reason: RECOVERY_REASON,
          requestedBy: RECOVERY_REQUESTED_BY,
          confirmation: bookmarked.bookmark,
        },
      });
      expect(await sourceCountOf({ live, term: afterTerm })).toBe(0);
      expect(await sourceCountOf({ live, term: beforeTerm })).toBe(1);
    },
    RECOVERY_TIMEOUT_MILLISECONDS,
  );
});
