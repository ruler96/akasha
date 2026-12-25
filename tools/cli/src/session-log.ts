import { outputTemplateOf, OutputTextKey, type SessionLog } from '@akasha/core';
import { errorTextOf } from './command-failure';

export function reportingFailures({
  log,
  report,
  locale,
}: {
  log: SessionLog;
  report: (message: string) => void;
  locale: string;
}): SessionLog {
  return {
    append: (facts) =>
      log.append(facts).catch((error: unknown) => {
        report(
          outputTemplateOf({ key: OutputTextKey.SessionLogNotWritten, locale, values: { reason: errorTextOf({ error, locale }) } }).text,
        );
      }),
    tail: (target) => log.tail(target),
  };
}
