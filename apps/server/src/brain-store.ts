import type { AgentRole } from '@akasha/core';
import { createMcpHandler } from 'agents/mcp/server';
import { DurableObject } from 'cloudflare:workers';
import { BRAIN_MIGRATIONS, applyBrainSchema } from './brain-schema';
import { RESOURCE_ROUTE } from './constants';
import { createDurableDatabase } from './durable-sql-database';
import { jevLanguageOf } from './jev-language';
import { createToolsServer } from './server';

export type BrainGrant = { role: AgentRole; clientId: string };

export class BrainStore extends DurableObject<Cloudflare.Env> {
  constructor(state: DurableObjectState, env: Cloudflare.Env) {
    super(state, env);
    state.blockConcurrencyWhile(async () => applyBrainSchema({ storage: state.storage, migrations: BRAIN_MIGRATIONS }));
  }

  serveMcp({ request, grant }: { request: Request; grant: BrainGrant }): Promise<Response> {
    const handler = createMcpHandler(
      () =>
        createToolsServer({
          context: {
            role: grant.role,
            clientId: grant.clientId,
            database: createDurableDatabase({ storage: this.ctx.storage }),
            typesafeKey: this.env.TYPESAFE_API_KEY,
            jevLanguage: jevLanguageOf({ value: this.env.JEV_LANGUAGE }),
          },
        }),
      { route: RESOURCE_ROUTE },
    );
    return handler.fetch(request);
  }
}
