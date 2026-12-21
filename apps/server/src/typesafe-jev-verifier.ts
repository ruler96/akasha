import {
  decideByJev,
  failureKindOfError,
  JEV_ERROR_EXCERPT_MAX_LENGTH,
  JevVerdictStatus,
  ProviderFailureKind,
  runJev,
  sanitizeTextOf,
  sliceTextOf,
  TypeSafeStatusError,
  verifierBodyOf,
  VERIFIER_UNAVAILABLE_MESSAGE,
  type JevLanguage,
  type JevVerdict,
  type JevVerifier,
} from '@akasha/core';

export function typeSafeJevVerifier({ key, fetcher }: { key: string | null; fetcher?: typeof fetch }): JevVerifier {
  return {
    verify: ({ text, language }) => verdictOf({ text, language, key, fetcher }),
  };
}

async function verdictOf({
  text,
  language,
  key,
  fetcher,
}: {
  text: string;
  language: JevLanguage;
  key: string | null;
  fetcher?: typeof fetch;
}): Promise<JevVerdict> {
  if (key === null) return failedVerdictOf({ failureKind: ProviderFailureKind.NotConfigured, detail: null });
  try {
    const { answers } = await runJev({ body: verifierBodyOf({ text, language }), key, fetcher });
    return { status: JevVerdictStatus.Decided, decision: decideByJev({ answers }) };
  } catch (error) {
    const failureKind = failureKindOfError({ error });
    const detail = detailOf({ error });
    console.error(VERIFIER_UNAVAILABLE_MESSAGE, failureKind, detail);
    return failedVerdictOf({ failureKind, detail });
  }
}

function failedVerdictOf({ failureKind, detail }: { failureKind: ProviderFailureKind; detail: string | null }): JevVerdict {
  return { status: JevVerdictStatus.Failed, failureKind, detail };
}

function detailOf({ error }: { error: unknown }): string | null {
  if (!(error instanceof TypeSafeStatusError)) return null;
  if (error.detail === null) return null;
  return sanitizeTextOf({ text: sliceTextOf({ text: error.detail, length: JEV_ERROR_EXCERPT_MAX_LENGTH }) });
}
