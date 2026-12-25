import { HTTP_NOT_FOUND_STATUS_CODE } from '../../../../libs/core/src/constants';
import { Domain, Sensitivity } from '../../../../libs/core/src';

export const FAKE_VERIFIER_URL = 'https://api.typesafe.ai/v1/systemone';

enum FakeQuestionType {
  Noul = 'noul',
  Choice = 'choice',
}

enum FakeQuestion {
  Sensitivity = 'sensitivity',
  Injection = 'injection',
  Commitment = 'commitment',
}

const DOMAIN_QUESTION_PREFIX = 'domain_';
const YES_PROBABILITY = 0.9;
const NO_PROBABILITY = 0.1;
const FAKE_INPUT_TOKENS = 100;
export const RENDEZVOUS_MARKER = 'rendezvous-between-two-intakes';
export const CLIENT_METADATA_ADDRESS = 'https://claude.example.com/oauth/client-metadata.json';
export const CLIENT_METADATA_NAME = 'Claude from metadata';
export const VERIFIER_CONFIRMED_DOMAIN = Domain.Home;
export const VERIFIER_SENSITIVITY = Sensitivity.Personal;

export const FAKE_VERIFIER_ANSWERS = {
  ...Object.fromEntries(
    Object.values(Domain).map((domain) => [
      `${DOMAIN_QUESTION_PREFIX}${domain}`,
      { type: FakeQuestionType.Noul, noul: domain === VERIFIER_CONFIRMED_DOMAIN ? YES_PROBABILITY : NO_PROBABILITY },
    ]),
  ),
  [FakeQuestion.Sensitivity]: {
    type: FakeQuestionType.Choice,
    choice: VERIFIER_SENSITIVITY,
    probabilities: {
      [Sensitivity.Public]: NO_PROBABILITY,
      [Sensitivity.Personal]: YES_PROBABILITY,
      [Sensitivity.Intimate]: 0,
      [Sensitivity.Secret]: 0,
    },
  },
  [FakeQuestion.Injection]: { type: FakeQuestionType.Noul, noul: NO_PROBABILITY },
  [FakeQuestion.Commitment]: { type: FakeQuestionType.Noul, noul: NO_PROBABILITY },
};

let firstArrival: (() => void) | null = null;

async function waitForSecondArrival(): Promise<void> {
  if (firstArrival !== null) {
    firstArrival();
    firstArrival = null;
    return;
  }
  await new Promise<void>((resolve) => {
    firstArrival = resolve;
  });
}

export async function answerFakeVerifier(request: Request): Promise<Response> {
  const body = await request.text();
  if (body.includes(RENDEZVOUS_MARKER)) await waitForSecondArrival();
  if (request.url === CLIENT_METADATA_ADDRESS) {
    return Response.json({
      client_id: CLIENT_METADATA_ADDRESS,
      client_name: CLIENT_METADATA_NAME,
      redirect_uris: ['http://127.0.0.1:53682/callback'],
      token_endpoint_auth_method: 'none',
    });
  }
  if (request.url !== FAKE_VERIFIER_URL) return new Response(null, { status: HTTP_NOT_FOUND_STATUS_CODE });
  return Response.json({ answers: FAKE_VERIFIER_ANSWERS, usage: { input_tokens: FAKE_INPUT_TOKENS, output_tokens: 0 } });
}
