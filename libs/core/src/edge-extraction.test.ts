import { describe, expect, it } from 'vitest';
import { RelationKind, Sensitivity } from './contract';
import { EdgeConfidence } from './graph-enums';
import { EdgeRejectionReason } from './edge-extractor-port';
import {
  edgeEligibilityOf,
  EdgeEligibility,
  isEligibleForChunkJudgment,
  screenedEdgesOf,
  redactedTextOf,
  splitWindowOf,
  textWindowsOf,
} from './edge-extraction';

import { EDGE_WINDOW_MAX_CHARACTERS, EDGE_WINDOW_OVERLAP_CHARACTERS } from './constants';

const NOTE = 'Helena é a esposa do dono e sócia da Brisa Tecnologia, que fica em Curitiba.';

describe('edge eligibility', () => {
  it('refuses empty text and text above the ceiling, and accepts the rest', () => {
    expect(edgeEligibilityOf({ text: ' \n ', sensitivity: Sensitivity.Personal, ceiling: Sensitivity.Personal })).toBe(
      EdgeEligibility.EmptyText,
    );
    expect(edgeEligibilityOf({ text: NOTE, sensitivity: Sensitivity.Intimate, ceiling: Sensitivity.Personal })).toBe(
      EdgeEligibility.AboveCeiling,
    );
    expect(edgeEligibilityOf({ text: NOTE, sensitivity: Sensitivity.Personal, ceiling: Sensitivity.Personal })).toBe(
      EdgeEligibility.Eligible,
    );
  });

  it('judges code, templates and specs by kind now, so their text is eligible', () => {
    expect(
      edgeEligibilityOf({
        text: 'export const x = 1;\nimport { y } from "./z";',
        sensitivity: Sensitivity.Personal,
        ceiling: Sensitivity.Personal,
      }),
    ).toBe(EdgeEligibility.Eligible);
    expect(
      edgeEligibilityOf({
        text: '{"$schema": "https://json-schema.org/draft/2020-12/schema"}',
        sensitivity: Sensitivity.Personal,
        ceiling: Sensitivity.Personal,
      }),
    ).toBe(EdgeEligibility.Eligible);
  });
});

describe('chunk judgment eligibility', () => {
  it('refuses empty text and text above the ceiling only, the owner ignores code, templates and specs per chunk', () => {
    expect(isEligibleForChunkJudgment({ text: ' ', sensitivity: Sensitivity.Personal, ceiling: Sensitivity.Personal })).toBe(false);
    expect(
      isEligibleForChunkJudgment({ text: 'export const x = 1;', sensitivity: Sensitivity.Personal, ceiling: Sensitivity.Personal }),
    ).toBe(true);
    expect(isEligibleForChunkJudgment({ text: NOTE, sensitivity: Sensitivity.Intimate, ceiling: Sensitivity.Personal })).toBe(false);
  });
});

describe('redaction before the model reads the text', () => {
  it('replaces a CPF, a CNPJ and a phone number', () => {
    expect(redactedTextOf({ text: 'CPF 123.456.789-09 e CNPJ 12.345.678/0001-90' })).toBe('CPF [redigido] e CNPJ [redigido]');
    expect(redactedTextOf({ text: 'ligue para +55 41 99999-0000 amanhã' })).toBe('ligue para [redigido] amanhã');
  });

  it('replaces a run of eight or more digits and keeps a shorter number', () => {
    expect(redactedTextOf({ text: 'conta 12345678 e lote 1234567' })).toBe('conta [redigido] e lote 1234567');
  });

  it('leaves text without personal numbers unchanged', () => {
    expect(redactedTextOf({ text: NOTE })).toBe(NOTE);
  });
});

describe('windows of a long text', () => {
  it('keeps a text of exactly the window size in one window', () => {
    expect(textWindowsOf({ text: 'a'.repeat(EDGE_WINDOW_MAX_CHARACTERS) })).toHaveLength(1);
  });

  it('splits one character more into two windows that overlap by the overlap size', () => {
    const text = 'a'.repeat(EDGE_WINDOW_MAX_CHARACTERS + 1);
    const windows = textWindowsOf({ text });
    expect(windows).toHaveLength(2);
    const [firstWindow, secondWindow] = windows;
    expect(secondWindow).toHaveLength(EDGE_WINDOW_OVERLAP_CHARACTERS + 1);
    expect(firstWindow?.slice(-EDGE_WINDOW_OVERLAP_CHARACTERS)).toBe(secondWindow?.slice(0, EDGE_WINDOW_OVERLAP_CHARACTERS));
  });

  it('gives no window for an empty text', () => {
    expect(textWindowsOf({ text: '' })).toEqual([]);
  });
});

describe('the rule filter', () => {
  const edge = (overrides: Partial<{ from: string; to: string; evidence: string; relation: RelationKind }>) => ({
    from: 'Helena',
    relation: RelationKind.MemberOf,
    label: 'member_of',
    to: 'Brisa Tecnologia',
    evidence: 'sócia da Brisa Tecnologia',
    validFrom: null,
    confidence: EdgeConfidence.Implied,
    ...overrides,
  });

  it('keeps an edge whose evidence is a literal span of the window, with no rejection', () => {
    expect(screenedEdgesOf({ edges: [edge({})], window: NOTE })).toEqual({ edges: [edge({})], rejections: [] });
  });

  it('drops an edge whose evidence is altered, and counts it as ungrounded', () => {
    expect(screenedEdgesOf({ edges: [edge({ evidence: 'sócia da Brisa Tech' })], window: NOTE })).toEqual({
      edges: [],
      rejections: [{ reason: EdgeRejectionReason.Ungrounded, count: 1 }],
    });
  });

  it('drops an edge with a placeholder on either side, with or without accents or case, and counts it as a placeholder', () => {
    expect(screenedEdgesOf({ edges: [edge({ from: 'Ela' })], window: `Ela é sócia da Brisa Tecnologia. ${NOTE}` })).toEqual({
      edges: [],
      rejections: [{ reason: EdgeRejectionReason.Placeholder, count: 1 }],
    });
    expect(screenedEdgesOf({ edges: [edge({ to: 'Você' })], window: 'sócia da Brisa Tecnologia, você' }).edges).toEqual([]);
    expect(screenedEdgesOf({ edges: [edge({ from: 'Sócio' })], window: NOTE }).edges).toEqual([]);
  });

  it('drops a self-link, with names that differ only in accents or case, and counts it as a self-link', () => {
    expect(screenedEdgesOf({ edges: [edge({ from: 'Brisa Tecnologia', to: 'brisa tecnologia' })], window: NOTE })).toEqual({
      edges: [],
      rejections: [{ reason: EdgeRejectionReason.SelfLink, count: 1 }],
    });
  });
});

describe('splitting a truncated window', () => {
  it('splits at the last line break before the middle, so no line is cut', () => {
    const text = 'primeira linha\nsegunda linha\nterceira linha';
    expect(splitWindowOf({ text })).toEqual(['primeira linha', '\nsegunda linha\nterceira linha']);
  });

  it('splits at the last space before the middle when there is no line break', () => {
    expect(splitWindowOf({ text: 'Helena é a esposa do dono' })).toEqual(['Helena é a', ' esposa do dono']);
  });

  it('splits in the middle when the text has no break at all', () => {
    expect(splitWindowOf({ text: 'abcdefgh' })).toEqual(['abcd', 'efgh']);
  });
});
