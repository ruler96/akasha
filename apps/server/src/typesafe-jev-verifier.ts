import {
  failureKindOfError,
  JEV_ERROR_EXCERPT_MAX_LENGTH,
  JevVerdictStatus,
  ProviderFailureKind,
  sanitizeTextOf,
  sliceTextOf,
  TypeSafeStatusError,
  VERIFIER_UNAVAILABLE_MESSAGE,
  type JevLanguage,
  type JevVerdict,
  type JevVerifier,
} from '@akasha/core';
import { decisionWithRefusalRetry, type JevTransport } from '@akasha/jev-client';

export function typeSafeJevVerifier({ key, transportOf }: { key: string | null; transportOf: () => JevTransport }): JevVerifier {
  return {
    verify: ({ text, language }) => verdictOf({ text, language, key, transportOf }),
  };
}

async function verdictOf({
  text,
  language,
  key,
  transportOf,
}: {
  text: string;
  language: JevLanguage;
  key: string | null;
  transportOf: () => JevTransport;
}): Promise<JevVerdict> {
  if (key === null) return failedVerdictOf({ failureKind: ProviderFailureKind.NotConfigured, detail: null });
  const transport = transportOf();
  try {
    const decision = await decisionWithRefusalRetry({ text, key, language, transport });
    return { status: JevVerdictStatus.Decided, decision };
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
