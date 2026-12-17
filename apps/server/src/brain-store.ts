import { AgentRole, registerMediaStatement, visibleBoxesStatement, type BoxRecord } from '@akasha/core';
import { createMcpHandler } from 'agents/mcp/server';
import { DurableObject } from 'cloudflare:workers';
import type { AccountCapability } from './account-capability';
import type { ConnectionCapability } from './connection-capability';
import type { VerificationFlight } from './context';
import { BRAIN_MIGRATIONS, applyBrainSchema } from './brain-schema';
import { RESOURCE_ROUTE } from './constants';
import { createDurableDatabase } from './durable-sql-database';
import { jevLanguageOf } from './jev-language';
import { verifierKeyOf } from './verifier-key';
import { createToolsServer } from './server';
import { nowInstant } from './time';

export type BrainGrant = { role: AgentRole; clientId: string; allowedBoxes: string[] | null; isSetupNeeded: boolean };

export class BrainStore extends DurableObject<Cloudflare.Env> {
  private readonly verificationFlight: VerificationFlight = { isRunning: false };

  constructor(state: DurableObjectState, env: Cloudflare.Env) {
    super(state, env);
    state.blockConcurrencyWhile(async () => applyBrainSchema({ storage: state.storage, migrations: BRAIN_MIGRATIONS }));
  }

  async reachableSlugs({ role, slugs }: { role: AgentRole; slugs: string[] }): Promise<string[]> {
    const database = createDurableDatabase({ storage: this.ctx.storage });
    const boxes = await database.all<BoxRecord>(visibleBoxesStatement({ scope: { role, allowedBoxes: slugs } }));
    return boxes.map((box) => box.slug);
  }

  async registerMedia({ sha256, mime, size }: { sha256: string; mime: string; size: number }): Promise<void> {
    await createDurableDatabase({ storage: this.ctx.storage }).run(registerMediaStatement({ sha256, mime, size, at: nowInstant() }));
  }

  async serveMcp({
    request,
    grant,
    account,
    connection,
  }: {
    request: Request;
    grant: BrainGrant;
    account: AccountCapability | null;
    connection: ConnectionCapability;
  }): Promise<Response> {
    const handler = createMcpHandler(
      () =>
        createToolsServer({
          context: {
            scope: { role: grant.role, allowedBoxes: grant.allowedBoxes },
            clientId: grant.clientId,
            database: createDurableDatabase({ storage: this.ctx.storage }),
            typesafeKey: verifierKeyOf({ value: this.env.TYPESAFE_API_KEY }),
            jevLanguage: jevLanguageOf({ value: this.env.JEV_LANGUAGE }),
            connection,
            verificationFlight: this.verificationFlight,
          },
          account,
          isSetupNeeded: grant.isSetupNeeded,
        }),
      { route: RESOURCE_ROUTE },
    );
    const response = await handler.fetch(request);
    return new Response(await response.arrayBuffer(), response);
  }
}
