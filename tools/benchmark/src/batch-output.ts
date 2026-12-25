import { z } from 'zod';
import { classificationSchema, FailureReason } from './classification';
import { LIST_END_MARKER, LIST_START_MARKER, MISSING_POSITION } from './constants';
import type { BatchResult, OutputFailure } from './types/classification.types';

const listSchema = z.array(z.unknown());
const identifierSchema = z.object({ id: z.string() });

export function parseBatchOutput({ outputText, expectedIds }: { outputText: string | null; expectedIds: string[] }): BatchResult {
  if (outputText === null) return { results: [], failures: expectedIds.map((id) => ({ id, reason: FailureReason.EmptyResponse })) };
  const validatedList = listSchema.safeParse(readJsonList({ outputText }));
  if (!validatedList.success) return { results: [], failures: expectedIds.map((id) => ({ id, reason: FailureReason.NoJsonArray })) };
  const evaluatedElements = validatedList.data.map((element) => ({
    element,
    evaluation: classificationSchema.safeParse(element),
  }));
  const results = evaluatedElements.flatMap(({ evaluation }) => (evaluation.success ? [evaluation.data] : []));
  const elementFailures = evaluatedElements.flatMap(({ element, evaluation }): OutputFailure[] => {
    if (evaluation.success) return [];
    const identifier = identifierSchema.safeParse(element);
    if (!identifier.success) return [];
    return [{ id: identifier.data.id, reason: FailureReason.InvalidOutput, detail: z.prettifyError(evaluation.error) }];
  });
  const resolvedIds = [...results.map((result) => result.id), ...elementFailures.map((failure) => failure.id)];
  const missingFailures = expectedIds
    .filter((id) => !resolvedIds.includes(id))
    .map((id): OutputFailure => ({ id, reason: FailureReason.Missing }));
  return { results, failures: [...elementFailures, ...missingFailures] };
}

function readJsonList({ outputText }: { outputText: string }): unknown {
  const startPosition = outputText.indexOf(LIST_START_MARKER);
  const endPosition = outputText.lastIndexOf(LIST_END_MARKER);
  const isListMissing = startPosition === MISSING_POSITION || endPosition === MISSING_POSITION;
  if (isListMissing) return undefined;
  try {
    return JSON.parse(outputText.slice(startPosition, endPosition + LIST_END_MARKER.length)) as unknown;
  } catch {
    return undefined;
  }
}
