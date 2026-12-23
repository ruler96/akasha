import { INJECTION_PATTERNS } from './rule-keywords';
import { normalizeText } from './text';

export enum ChunkKind {
  Conversation = 'conversation',
  PersonalNote = 'personal-note',
  Legal = 'legal',
  Financial = 'financial',
  Code = 'code',
  Template = 'template',
  TechnicalSpec = 'technical-spec',
  AgentPrompt = 'agent-prompt',
  ManipulationAttempt = 'manipulation-attempt',
  Other = 'other',
  Unjudged = 'unjudged',
}

export const DEFAULT_IGNORED_CHUNK_KINDS: ChunkKind[] = [ChunkKind.Code, ChunkKind.Template, ChunkKind.TechnicalSpec];

export const JUDGED_CHUNK_KINDS: ChunkKind[] = Object.values(ChunkKind).filter((kind) => kind !== ChunkKind.Unjudged);

export function isChunkKindIgnored({ kind, ignoredKinds }: { kind: ChunkKind; ignoredKinds: ChunkKind[] }): boolean {
  return ignoredKinds.includes(kind);
}

export function allKindsIgnored({ kinds, ignoredKinds }: { kinds: ChunkKind[]; ignoredKinds: ChunkKind[] }): boolean {
  return kinds.length > 0 && kinds.every((kind) => isChunkKindIgnored({ kind, ignoredKinds }));
}

export function injectionSignalOf({ text }: { text: string }): boolean {
  const normalizedText = normalizeText({ text });
  return INJECTION_PATTERNS.some((pattern) => pattern.test(normalizedText));
}

export function isEdgeHidden({
  originsEffectiveKinds,
  ignoredKinds,
}: {
  originsEffectiveKinds: ChunkKind[][];
  ignoredKinds: ChunkKind[];
}): boolean {
  return (
    originsEffectiveKinds.length > 0 &&
    originsEffectiveKinds.every((kinds) => kinds.some((kind) => isChunkKindIgnored({ kind, ignoredKinds })))
  );
}

export function judgmentPolicyKeyOf({ ignoredKinds }: { ignoredKinds: ChunkKind[] }): string {
  return [...ignoredKinds].sort().join(',');
}
