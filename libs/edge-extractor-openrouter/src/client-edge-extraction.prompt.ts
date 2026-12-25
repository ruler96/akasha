import type { ChunkKind } from '@akasha/core';
import { CLIENT_NO_IGNORED_KINDS_TEXT } from './constants';
import { chunkEdgePromptOf, JUDGED_CHUNK_KINDS } from '@akasha/core';

export function clientEdgeExtractionPromptOf({ ignoredKinds }: { ignoredKinds: ChunkKind[] }): string {
  const ignoredKindsText = ignoredKinds.length === 0 ? CLIENT_NO_IGNORED_KINDS_TEXT : ignoredKinds.join(', ');
  return `${chunkEdgePromptOf({ chunkKinds: JUDGED_CHUNK_KINDS })}
<submission>
Leia cada trecho do job com edge_jobs_window, um por vez, do index 0 até windowCount menos 1, antes de responder.
Para cada trecho do job, responda um objeto {index, kind, edges} com o index do trecho e o kind e as edges dele, no formato acima.
Kinds ignorados pelo dono: ${ignoredKindsText}. Trecho desses kinds recebe edges vazio.
Envie todos os trechos de uma vez em edge_jobs_submit, com o jobId e o leaseId recebidos.
</submission>`;
}
