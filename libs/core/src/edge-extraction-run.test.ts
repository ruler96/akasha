import { describe, expect, it } from 'vitest';
import { RelationKind } from './contract';
import { EdgeConfidence } from './graph-enums';
import { EDGE_REDACTED_MARK, EDGE_WINDOW_MAX_CHARACTERS } from './constants';
import { EdgeExtractionFailureReason } from './edge-extractor-port';
import type { EdgeExtraction, EdgeExtractionFailure, EdgeExtractor } from './edge-extractor-port';
import { EdgeRunStatus, extractEdgesOf } from './edge-extraction-run';
import { VerificationLanguage } from './verification-language';

const TEXT = 'Helena é sócia da Brisa Tecnologia. CPF 123.456.789-09 aparece aqui.';
const EDGE = {
  from: 'Helena',
  relation: RelationKind.MemberOf,
  label: 'sócia',
  to: 'Brisa Tecnologia',
  evidence: 'sócia da Brisa Tecnologia',
  validFrom: null,
  confidence: EdgeConfidence.Implied,
};
const COST_PER_CALL = 0.01;

function fakeExtractor({ responses }: { responses: (EdgeExtraction | EdgeExtractionFailure)[] }): EdgeExtractor & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    extract: async ({ text }: { text: string; language: VerificationLanguage }) => {
      calls.push(text);
      const response = responses[Math.min(calls.length - 1, responses.length - 1)];
      if (response === undefined) throw new Error('no fake response');
      return response;
    },
  };
}

describe('extracting the edges of one source', () => {
  it('grounds an edge against the redacted window the model saw, so evidence quoting the raw CPF is dropped', async () => {
    const quotingRawCpf = { ...EDGE, evidence: 'CPF 123.456.789-09 aparece aqui' };
    const extractor = fakeExtractor({ responses: [{ edges: [quotingRawCpf], rejections: [], costUsd: COST_PER_CALL }] });
    const outcome = await extractEdgesOf({ extractor, text: TEXT, language: VerificationLanguage.Portuguese });
    expect(outcome).toEqual({ status: EdgeRunStatus.Extracted, edges: [], costUsd: COST_PER_CALL });
  });

  it('keeps an edge whose evidence quotes the redaction mark the model saw', async () => {
    const quotingMark = { ...EDGE, evidence: `CPF ${EDGE_REDACTED_MARK} aparece aqui` };
    const extractor = fakeExtractor({ responses: [{ edges: [quotingMark], rejections: [], costUsd: COST_PER_CALL }] });
    const outcome = await extractEdgesOf({ extractor, text: TEXT, language: VerificationLanguage.Portuguese });
    expect(outcome).toEqual({ status: EdgeRunStatus.Extracted, edges: [quotingMark], costUsd: COST_PER_CALL });
  });

  it('returns the grounded edges with the cost of the call', async () => {
    const extractor = fakeExtractor({ responses: [{ edges: [EDGE], rejections: [], costUsd: COST_PER_CALL }] });
    const outcome = await extractEdgesOf({ extractor, text: TEXT, language: VerificationLanguage.Portuguese });
    expect(outcome).toEqual({ status: EdgeRunStatus.Extracted, edges: [EDGE], costUsd: COST_PER_CALL });
  });

  it('sends the redacted text to the extractor, never the raw personal number', async () => {
    const extractor = fakeExtractor({ responses: [{ edges: [], rejections: [], costUsd: 0 }] });
    await extractEdgesOf({ extractor, text: TEXT, language: VerificationLanguage.Portuguese });
    expect(extractor.calls).toEqual([expect.not.stringContaining('123.456.789-09')]);
    expect(extractor.calls[0]).toContain('[redigido]');
  });

  it('calls once per window and keeps one copy of an edge found in the overlap', async () => {
    const longText = `${'a'.repeat(EDGE_WINDOW_MAX_CHARACTERS - 50)} ${TEXT}`;
    const extractor = fakeExtractor({ responses: [{ edges: [EDGE], rejections: [], costUsd: COST_PER_CALL }] });
    const outcome = await extractEdgesOf({ extractor, text: longText, language: VerificationLanguage.Portuguese });
    expect(extractor.calls).toHaveLength(2);
    expect(outcome).toEqual({ status: EdgeRunStatus.Extracted, edges: [EDGE], costUsd: 2 * COST_PER_CALL });
  });

  it('drops an edge the rule filter refuses', async () => {
    const extractor = fakeExtractor({ responses: [{ edges: [{ ...EDGE, from: 'Ela' }], rejections: [], costUsd: COST_PER_CALL }] });
    const outcome = await extractEdgesOf({ extractor, text: TEXT, language: VerificationLanguage.Portuguese });
    expect(outcome).toEqual({ status: EdgeRunStatus.Extracted, edges: [], costUsd: COST_PER_CALL });
  });

  it('retries an invalid response once and succeeds on the second answer', async () => {
    const extractor = fakeExtractor({
      responses: [
        { reason: EdgeExtractionFailureReason.InvalidResponse, costUsd: 0, invalidPath: null },
        { edges: [EDGE], rejections: [], costUsd: COST_PER_CALL },
      ],
    });
    const outcome = await extractEdgesOf({ extractor, text: TEXT, language: VerificationLanguage.Portuguese });
    expect(extractor.calls).toHaveLength(2);
    expect(outcome).toEqual({ status: EdgeRunStatus.Extracted, edges: [EDGE], costUsd: COST_PER_CALL });
  });

  it('fails with the reason after an invalid response twice', async () => {
    const extractor = fakeExtractor({
      responses: [{ reason: EdgeExtractionFailureReason.InvalidResponse, costUsd: 0, invalidPath: null }],
    });
    const outcome = await extractEdgesOf({ extractor, text: TEXT, language: VerificationLanguage.Portuguese });
    expect(extractor.calls).toHaveLength(2);
    expect(outcome).toEqual({ status: EdgeRunStatus.Failed, reason: EdgeExtractionFailureReason.InvalidResponse });
  });

  it('fails at once with a rate limit and does not retry it here', async () => {
    const extractor = fakeExtractor({ responses: [{ reason: EdgeExtractionFailureReason.RateLimited, costUsd: 0, invalidPath: null }] });
    const outcome = await extractEdgesOf({ extractor, text: TEXT, language: VerificationLanguage.Portuguese });
    expect(extractor.calls).toHaveLength(1);
    expect(outcome).toEqual({ status: EdgeRunStatus.Failed, reason: EdgeExtractionFailureReason.RateLimited });
  });
});
