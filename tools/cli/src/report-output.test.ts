import { DEFAULT_LOCALE, PORTUGUESE_LOCALE } from '@akasha/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { extractionRetryLines } from './extraction-command';
import { moveReportLines } from './move-command';
import { writeReportOf } from './report-output';
import { verifyReportLines } from './verify-command';
import { watchStatusLinesOf } from './watch-run';

const UNSUPPORTED_LOCALE = 'fr-FR';

describe('akasha report lines in pt-BR', () => {
  it('writes the move summary and failures in Portuguese', () => {
    const report = { moved: 2, unchanged: 1, failures: [{ requested: 'missing', reason: 'Source not found' }] };
    expect(moveReportLines({ report, locale: PORTUGUESE_LOCALE })).toEqual([
      'movidos 2, 1 já estavam na caixa, 1 falharam',
      'missing: Source not found',
    ]);
  });

  it('writes the verify summary in Portuguese, dry run and real', () => {
    const report = { pages: 1, sources: 3, verified: 2, unavailable: 1, estimatedUsd: 0.5 };
    expect(verifyReportLines({ report, dryRun: false, locale: PORTUGUESE_LOCALE })).toEqual([
      'verificadas 2 de 3 fontes, 1 indisponíveis e deixadas para a próxima execução',
    ]);
    expect(verifyReportLines({ report, dryRun: true, locale: PORTUGUESE_LOCALE })).toEqual([
      'Simulação: 3 fontes para verificar, custo estimado US$0.500000',
    ]);
  });

  it('writes the extraction retry line in Portuguese', () => {
    expect(extractionRetryLines({ retried: 4, locale: PORTUGUESE_LOCALE })).toEqual([
      '4 jobs de mídia com falha na fila para nova tentativa',
    ]);
  });

  it('writes the watched folder status in Portuguese', () => {
    const store = {
      folders: [{ folder: '/Receipts', box: 'receipts' }],
      seen: { '/Receipts': { '/Receipts/a.pdf': { sha256: 'a', size: 1, modifiedAt: 1 } } },
      pending: [],
    };
    expect(watchStatusLinesOf({ store, locale: PORTUGUESE_LOCALE })).toEqual(['/Receipts -> caixa receipts: 1 arquivos vistos']);
  });
});

describe('akasha report output for a locale without text', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('prints the no-text note before English lines', () => {
    const writes: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => {
      writes.push(String(chunk));
      return true;
    });
    const report = { moved: 1, unchanged: 0, failures: [] };
    writeReportOf({ lines: moveReportLines({ report, locale: UNSUPPORTED_LOCALE }), locale: UNSUPPORTED_LOCALE });
    expect(writes).toEqual([`no text for ${UNSUPPORTED_LOCALE}, showing English\n`, 'moved 1, 0 already in the box, 0 failed\n']);
  });

  it('prints no note for a locale with text', () => {
    const writes: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => {
      writes.push(String(chunk));
      return true;
    });
    writeReportOf({ lines: extractionRetryLines({ retried: 0, locale: DEFAULT_LOCALE }), locale: DEFAULT_LOCALE });
    expect(writes).toEqual(['queued 0 failed media jobs for another attempt\n']);
  });
});
