import { DurableObject } from 'cloudflare:workers';
import type {
  AgentRole,
  Clock,
  Random,
  SqlDatabase,
  VerificationLanguage,
  ChunkKind,
  RelationshipReview,
  Sensitivity,
  UserLocale,
} from '@akasha/core';
import { sqliteBrainSchemaOf } from '@akasha/store-sqlite';
import type { AccountCapabilityPort, ConnectionCapabilityPort } from '../capabilities';
import type { BrainCore, BrainGrant, BrainPort, BrainRuntime } from '../brain-core';
import type { MediaAlarmDependencies } from '../brain-dependencies';
import type { MediaVerifier } from '../media-extraction-runner';
import { createDurableDatabase } from './durable-sql-database';

export class DurableBrainStore extends DurableObject<Cloudflare.Env> implements BrainPort {
  private readonly brain: BrainCore;

  constructor(
    state: DurableObjectState,
    env: Cloudflare.Env,
    {
      exposeSqlErrorCause,
      brainOf,
    }: { exposeSqlErrorCause: () => boolean; brainOf: (input: { runtime: BrainRuntime; database: SqlDatabase }) => BrainCore },
  ) {
    super(state, env);
    const schema = sqliteBrainSchemaOf({
      execute: (statement) => state.storage.sql.exec(statement).toArray(),
      transaction: (closure) => state.storage.transactionSync(closure),
    });
    const applySchema = async () => schema.apply();
    const database = createDurableDatabase({ storage: state.storage, exposeCause: exposeSqlErrorCause });
    this.brain = brainOf({
      runtime: {
        storage: state.storage,
        abort: (reason) => this.ctx.abort(reason),
        applySchema,
      },
      database,
    });
    state.blockConcurrencyWhile(applySchema);
  }

  async reachableSlugs({ role, slugs }: { role: AgentRole; slugs: string[] }): Promise<string[]> {
    return this.brain.reachableSlugs({ role, slugs });
  }

  async bookmark(): Promise<string> {
    return this.brain.bookmark();
  }

  async armRestore({ bookmark }: { bookmark: string }): Promise<void> {
    return this.brain.armRestore({ bookmark });
  }

  async restart(): Promise<void> {
    return this.brain.restart();
  }

  async deleteAll(): Promise<void> {
    return this.brain.deleteAll();
  }

  async countSources(): Promise<number> {
    return this.brain.countSources();
  }

  async mediaSha256s(): Promise<string[]> {
    return this.brain.mediaSha256s();
  }

  async registerMedia({ sha256, mime, size }: { sha256: string; mime: string; size: number }): Promise<void> {
    return this.brain.registerMedia({ sha256, mime, size });
  }

  async scheduleMediaExtraction({ ownerId }: { ownerId: string }): Promise<void> {
    return this.brain.scheduleMediaExtraction({ ownerId });
  }

  async runMediaExtractionSlice({
    extractor,
    verify,
    port,
    random,
    clock,
  }: MediaAlarmDependencies & { verify: MediaVerifier; random: Random; clock: Clock }): Promise<string | null> {
    return this.brain.runMediaExtractionSlice({ extractor, verify, port, random, clock });
  }

  async runEdgeExtractionSlice({ language }: { language: VerificationLanguage }): Promise<string | null> {
    return this.brain.runEdgeExtractionSlice({ language });
  }

  async scheduleSourceVectors(): Promise<void> {
    return this.brain.scheduleSourceVectors();
  }

  async alarm(): Promise<void> {
    return this.brain.alarm();
  }

  async serveMcp({
    request,
    grant,
    account,
    connection,
    ownerId,
    userLocale,
    edgeCeiling,
    relationshipReview,
    ignoredChunkKinds,
  }: {
    request: Request;
    grant: BrainGrant;
    account: AccountCapabilityPort | null;
    connection: ConnectionCapabilityPort;
    ownerId: string;
    userLocale: UserLocale;
    edgeCeiling: Sensitivity;
    relationshipReview: RelationshipReview;
    ignoredChunkKinds: ChunkKind[];
  }): Promise<Response> {
    return this.brain.serveMcp({
      request,
      grant,
      account,
      connection,
      ownerId,
      userLocale,
      edgeCeiling,
      relationshipReview,
      ignoredChunkKinds,
    });
  }
}
