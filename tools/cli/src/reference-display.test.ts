import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE } from '@akasha/core';
import { importReportLines } from './import-command';
import type { ImportReport } from './types/import-command.types';
import { moveReportLines } from './move-command';
import { redactedReasonOf, shortReferenceOf } from './reference-display';

const LOCAL_PATH = '/Users/someone/Documents/Family/divorce-letter.pdf';
const SHORT_NAME = 'divorce-letter.pdf';

function importReportWith({ failures }: { failures: ImportReport['failures'] }): ImportReport {
  return {
    dryRun: false,
    planned: 1,
    alreadyDone: 0,
    batches: 1,
    mediaToUpload: 0,
    estimatedVerifyUsd: 0,
    created: 0,
    skipped: 0,
    superseded: 0,
    withExceptions: 0,
    failures,
    refusedMedia: [],
    moved: [],
    boxesCreated: [],
    boxesDiffering: [],
    attachable: 0,
    duplicatesNotAttached: [LOCAL_PATH],
    attached: 0,
    renditionFailures: [],
    attachFailures: [{ externalReference: LOCAL_PATH, reason: `could not read ${LOCAL_PATH}` }],
  };
}

describe('reference display', () => {
  it('shows the basename of a local path', () => {
    expect(shortReferenceOf({ reference: LOCAL_PATH })).toBe(SHORT_NAME);
  });

  it('redacts the full path out of a reason the server wrote', () => {
    expect(redactedReasonOf({ reason: `could not read ${LOCAL_PATH}`, reference: LOCAL_PATH })).toBe(`could not read ${SHORT_NAME}`);
  });

  it('keeps full paths out of the import report lines', () => {
    const lines = importReportLines({
      report: importReportWith({ failures: [{ externalReference: LOCAL_PATH, reason: 'rejected' }] }),
      locale: DEFAULT_LOCALE,
    });
    expect(lines.join('\n')).not.toContain('/Users/');
    expect(lines).toContain(`failed ${SHORT_NAME}: rejected`);
    expect(lines).toContain(`not attached ${SHORT_NAME}: its content is already registered under another reference`);
  });

  it('keeps full paths out of the move report lines', () => {
    const lines = moveReportLines({
      report: { moved: 0, unchanged: 0, failures: [{ requested: LOCAL_PATH, reason: `no source for ${LOCAL_PATH}` }] },
      locale: DEFAULT_LOCALE,
    });
    expect(lines.join('\n')).not.toContain('/Users/');
    expect(lines).toContain(`${SHORT_NAME}: no source for ${SHORT_NAME}`);
  });
});
