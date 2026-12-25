import { MEDIA_NOTHING_SUPPORTED_REASON, MEDIA_NOT_SUPPORTED_YET_REASON, NotImportedReason, DEFAULT_LOCALE } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { notImportedItemsOf, unknownBinaryItemsOf } from './watch-not-imported';
import type { WatchedFile } from './types/watch-changes.types';

const FONT: WatchedFile = {
  path: '/Receipts/font.ttf',
  sha256: 'fff',
  size: 10,
  mime: 'application/octet-stream',
  modifiedDate: '2026-12-01',
  modifiedAt: 0,
};
const PDF: WatchedFile = {
  path: '/Receipts/receipt.pdf',
  sha256: 'aaa',
  size: 20,
  mime: 'application/pdf',
  modifiedDate: '2026-12-01',
  modifiedAt: 0,
};

describe('notImportedItemsOf', () => {
  it('maps refused media to the reason enum, with the mime as detail for an unsupported type', () => {
    const items = notImportedItemsOf({
      box: 'home',
      files: [FONT],
      outcome: {
        refusedMedia: [{ externalReference: 'watch:fff', sha256: 'fff', reason: `${MEDIA_NOT_SUPPORTED_YET_REASON}: video/mp4` }],
        renditionFailures: [],
        failures: [],
      },
    });
    expect(items).toEqual([
      {
        box: 'home',
        name: 'font.ttf',
        mime: 'application/octet-stream',
        size: 10,
        sha256: 'fff',
        reason: NotImportedReason.NotSupportedYet,
        detail: 'application/octet-stream',
      },
    ]);
  });

  it('maps a refusal with nothing supported to its reason, with no detail', () => {
    const items = notImportedItemsOf({
      box: 'home',
      files: [FONT],
      outcome: {
        refusedMedia: [{ externalReference: 'watch:fff', sha256: 'fff', reason: MEDIA_NOTHING_SUPPORTED_REASON }],
        renditionFailures: [],
        failures: [],
      },
    });
    expect(items.map(({ reason, detail }) => ({ reason, detail }))).toEqual([{ reason: NotImportedReason.NothingSupported, detail: null }]);
  });

  it('maps a rendition failure to rendition failed, with its text as detail, cut to the limit', () => {
    const longReason = 'x'.repeat(300);
    const items = notImportedItemsOf({
      box: 'home',
      files: [PDF],
      outcome: { refusedMedia: [], renditionFailures: [{ sha256: 'aaa', reason: longReason }], failures: [] },
    });
    expect(items).toEqual([
      {
        box: 'home',
        name: 'receipt.pdf',
        mime: 'application/pdf',
        size: 20,
        sha256: 'aaa',
        reason: NotImportedReason.RenditionFailed,
        detail: 'x'.repeat(200),
      },
    ]);
  });

  it('maps a file-level failure, found by its watch reference, to rendition failed', () => {
    const items = notImportedItemsOf({
      box: 'home',
      files: [PDF],
      outcome: { refusedMedia: [], renditionFailures: [], failures: [{ externalReference: 'watch:aaa', reason: 'server said no' }] },
    });
    expect(items.map(({ sha256, reason, detail }) => ({ sha256, reason, detail }))).toEqual([
      { sha256: 'aaa', reason: NotImportedReason.RenditionFailed, detail: 'server said no' },
    ]);
  });
});

describe('unknownBinaryItemsOf', () => {
  it('reports each file without an identified mime as not supported yet, with the unknown binary detail', () => {
    const unknown: WatchedFile = {
      path: '/Receipts/mystery.unknownext',
      sha256: 'ccc',
      size: 3,
      mime: null,
      modifiedDate: '2026-12-01',
      modifiedAt: 0,
    };

    expect(unknownBinaryItemsOf({ locale: DEFAULT_LOCALE, box: 'home', files: [unknown, PDF] })).toEqual([
      {
        box: 'home',
        name: 'mystery.unknownext',
        mime: 'application/octet-stream',
        size: 3,
        sha256: 'ccc',
        reason: NotImportedReason.NotSupportedYet,
        detail: 'unknown binary content',
      },
    ]);
  });

  it('writes the detail in Portuguese for a person who reads Portuguese', () => {
    const unknown: WatchedFile = {
      path: '/Receipts/mystery.unknownext',
      sha256: 'ccc',
      size: 3,
      mime: null,
      modifiedDate: '2026-12-01',
      modifiedAt: 0,
    };
    const [item] = unknownBinaryItemsOf({ locale: 'pt-BR', box: 'home', files: [unknown] });
    expect(item?.detail).toBe('conteúdo binário desconhecido');
  });
});
