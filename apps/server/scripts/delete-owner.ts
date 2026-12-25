import { OPERATOR_ROUTE } from '../src/constants';
import { HttpHeader } from '../src/enums';
import { operatorBodyOf, OPERATOR_TOKEN_VARIABLE, operatorTokenOf, parseOwnerDeletionArguments } from './delete-owner-command';
import { publicOriginOf } from './invite-command';
import { environmentOf, httpFetchOf, textFileReaderOf } from './adapters/node-adapters';

const httpFetch = httpFetchOf();
const environment = environmentOf();
const textFileReader = textFileReaderOf();
const CONFIGURATION_PATH = 'wrangler.toml';

async function main(): Promise<void> {
  const { ownerId, confirmation, mode, isRemote } = parseOwnerDeletionArguments({ args: process.argv.slice(2) });
  const origin = publicOriginOf({ configuration: textFileReader.readText({ path: CONFIGURATION_PATH }), isRemote });
  const operatorToken = operatorTokenOf({ value: environment.valueOf({ name: OPERATOR_TOKEN_VARIABLE }) });
  const response = await httpFetch(`${origin}${OPERATOR_ROUTE}`, {
    method: 'POST',
    headers: { [HttpHeader.Authorization]: `Bearer ${operatorToken}`, [HttpHeader.ContentType]: 'application/json' },
    body: operatorBodyOf({ ownerId, confirmation, mode }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`Owner deletion refused with status ${response.status}: ${text}`);
  console.log(text);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Owner deletion failed');
  process.exitCode = 1;
});
