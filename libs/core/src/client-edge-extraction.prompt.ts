import type { ChunkKind } from './chunk-kind';
import { chunkEdgePromptOf } from './edge-extraction.prompt';

const NO_IGNORED_KINDS_TEXT = 'nenhum';

export function clientEdgeExtractionPromptOf({
  chunkKinds,
  ignoredKinds,
}: {
  chunkKinds: readonly string[];
  ignoredKinds: ChunkKind[];
}): string {
  const ignoredKindsText = ignoredKinds.length === 0 ? NO_IGNORED_KINDS_TEXT : ignoredKinds.join(', ');
  return `${chunkEdgePromptOf({ chunkKinds })}
<submission>
Leia cada trecho do job com edge_jobs_window, um por vez, do index 0 até windowCount menos 1, antes de responder.
Para cada trecho do job, responda um objeto {index, kind, edges} com o index do trecho e o kind e as edges dele, no formato acima.
Kinds ignorados pelo dono: ${ignoredKindsText}. Trecho desses kinds recebe edges vazio.
Envie todos os trechos de uma vez em edge_jobs_submit, com o jobId e o leaseId recebidos.
</submission>`;
}
