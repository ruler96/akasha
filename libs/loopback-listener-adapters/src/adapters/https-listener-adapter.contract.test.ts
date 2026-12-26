import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll } from 'vitest';
import { describeHttpsListenerContract } from '@akasha/core/test-support';
import type { HttpsTlsOptions } from '@akasha/core';
import { nodeHttpsListener } from './https-listener-adapter';

const CERTIFICATE_PREFIX = 'https-listener-contract-';
const CERTIFICATE_HOST = 'localhost';
const LOOPBACK_ADDRESS = '127.0.0.1';
const CERTIFICATE_DAYS = '1';
let directory = '';
let tls: HttpsTlsOptions = { certificate: '', privateKey: '' };

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), CERTIFICATE_PREFIX));
  const certificatePath = join(directory, 'cert.pem');
  const keyPath = join(directory, 'key.pem');
  execFileSync('openssl', [
    'req',
    '-x509',
    '-newkey',
    'ec',
    '-pkeyopt',
    'ec_paramgen_curve:prime256v1',
    '-nodes',
    '-keyout',
    keyPath,
    '-out',
    certificatePath,
    '-days',
    CERTIFICATE_DAYS,
    '-subj',
    `/CN=${CERTIFICATE_HOST}`,
    '-addext',
    `subjectAltName=DNS:${CERTIFICATE_HOST},IP:${LOOPBACK_ADDRESS}`,
  ]);
  tls = { certificate: await readFile(certificatePath, 'utf8'), privateKey: await readFile(keyPath, 'utf8') };
});

afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

describeHttpsListenerContract({
  name: 'node',
  listenerOf: nodeHttpsListener,
  tlsOf: async () => tls,
  requestOf: ({ port, method, path, headers, body }) =>
    new Promise((resolve, reject) => {
      const outgoing = request({ host: LOOPBACK_ADDRESS, port, method, path, headers, ca: tls.certificate }, (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () =>
          resolve({
            status: response.statusCode === undefined ? 0 : response.statusCode,
            headers: Object.fromEntries(
              Object.entries(response.headers).flatMap(([name, value]) => (typeof value === 'string' ? [[name, value]] : [])),
            ),
            body: new Uint8Array(Buffer.concat(chunks)),
          }),
        );
      });
      outgoing.on('error', () => resolve(null));
      outgoing.end(body);
    }),
});
