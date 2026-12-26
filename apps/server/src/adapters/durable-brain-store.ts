import { DurableObject } from 'cloudflare:workers';
import type { AgentRole, Clock, Random, VerificationLanguage, ChunkKind, RelationshipReview, Sensitivity, UserLocale } from '@akasha/core';
import { applyBrainSchema, BRAIN_MIGRATIONS } from '@akasha/store-sqlite';
import { type AccountCapabilityPort } from '../account-capability-port';
import { type ConnectionCapabilityPort } from '../connection-capability-port';
import type { BrainCore } from '../brain-core';
import { type BrainGrant } from '../types/brain-core.types';
import { type BrainRuntime } from '../brain-runtime-port';
import { type BrainStorage } from '../brain-storage-port';
import { type BrainPort } from '../brain-port';
import { type MediaAlarmDependencies } from '../types/brain-dependencies.types';
import { type MediaVerifier } from '../types/media-extraction-runner.types';

function brainStorageOf({ storage }: { storage: DurableObjectStorage }): BrainStorage {
  return {
    snapshotMarker: () => storage.getCurrentBookmark(),
    restoreOnNextStart: async (marker) => {
      await storage.onNextSessionRestoreBookmark(marker);
    },
    clearWake: () => storage.deleteAlarm(),
    eraseAll: () => storage.deleteAll(),
    get: <Value>(key: string) => storage.get<Value>(key),
    put: <Value>(key: string, value: Value) => storage.put(key, value),
    scheduleWake: (timeMilliseconds) => storage.setAlarm(timeMilliseconds),
  };
}

export class DurableBrainStore extends DurableObject<Cloudflare.Env> implements BrainPort {
  private readonly brain: BrainCore;

  constructor(
    state: DurableObjectState,
    env: Cloudflare.Env,
    { brainOf, clock }: { brainOf: (input: { runtime: BrainRuntime }) => BrainCore; clock: Clock },
  ) {
    super(state, env);
    const applySchema = async () => applyBrainSchema({ storage: state.storage, migrations: BRAIN_MIGRATIONS, clock });
    this.brain = brainOf({
      runtime: {
        storage: brainStorageOf({ storage: state.storage }),
        abort: (reason) => this.ctx.abort(reason),
        applySchema,
      },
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
    htmlText,
    verify,
    port,
    random,
    clock,
  }: MediaAlarmDependencies & { verify: MediaVerifier; random: Random; clock: Clock }): Promise<string | null> {
    return this.brain.runMediaExtractionSlice({ extractor, htmlText, verify, port, random, clock });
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
