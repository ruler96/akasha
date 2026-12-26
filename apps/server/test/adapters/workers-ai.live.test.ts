import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LIVE_CALL_LIMIT,
  LIVE_ERROR_BODY_MAX_CHARACTERS,
  LIVE_PDF_BYTES_TEXT,
  LIVE_PPTX_BASE64,
  LIVE_PNG_BASE64,
  LIVE_SPEECH_SAMPLE_RATE,
  LIVE_SPEECH_TEXT,
  LIVE_SPEECH_VOICE,
  LIVE_SPEECH_WORD,
  LIVE_WAV_SECONDS,
  LIVE_WAV_SAMPLE_RATE,
} from './live-constants';
import { PDF_MIME, PPTX_MIME } from '@akasha/core';
import { SOURCE_EMBEDDING_DIMENSION } from '../../src/constants';
import { SOURCE_EMBEDDING_MODEL } from '../../src/adapters/embedder-adapter';
import { MEDIA_VISION_MODEL } from '../../src/adapters/extractor-adapter';

const MEDIA_TRANSCRIPTION_MODEL = '@cf/openai/whisper-large-v3-turbo';

const ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID;
const API_TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const API_BASE = 'https://api.cloudflare.com/client/v4';
const BYTES_PER_SAMPLE = 2;
const WAV_HEADER_BYTES = 44;
const CHANNELS = 1;

let callCount = 0;

function requireCredentials(): { accountId: string; token: string } {
  if (ACCOUNT_ID === undefined || API_TOKEN === undefined) {
    throw new Error('Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to run the live Workers AI contract');
  }
  return { accountId: ACCOUNT_ID, token: API_TOKEN };
}

function bodyExcerptOf({ payload }: { payload: string }): string {
  return payload.slice(0, LIVE_ERROR_BODY_MAX_CHARACTERS);
}

async function runModel<Answer>({ model, body }: { model: string; body: unknown }): Promise<Answer> {
  const { accountId, token } = requireCredentials();
  if (callCount >= LIVE_CALL_LIMIT) throw new Error(`Live call limit of ${LIVE_CALL_LIMIT} reached`);
  callCount += 1;
  const response = await fetch(`${API_BASE}/accounts/${accountId}/ai/run/${model}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = await response.text();
  if (!response.ok) throw new Error(`Workers AI ${model} answered ${response.status}: ${bodyExcerptOf({ payload })}`);
  return (JSON.parse(payload) as { success: boolean; result: Answer }).result;
}

async function convertToMarkdown({
  bytes,
  mime,
  fileName,
}: {
  bytes: BlobPart;
  mime: string;
  fileName: string;
}): Promise<{ format: string; data: string }[]> {
  const { accountId, token } = requireCredentials();
  if (callCount >= LIVE_CALL_LIMIT) throw new Error(`Live call limit of ${LIVE_CALL_LIMIT} reached`);
  callCount += 1;
  const form = new FormData();
  form.append('files', new Blob([bytes], { type: mime }), fileName);
  const response = await fetch(`${API_BASE}/accounts/${accountId}/ai/tomarkdown`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const payload = await response.text();
  if (!response.ok) throw new Error(`Workers AI toMarkdown answered ${response.status}: ${bodyExcerptOf({ payload })}`);
  return (JSON.parse(payload) as { success: boolean; result: { format: string; data: string }[] }).result;
}

function spokenMp3Base64(): string {
  const directory = mkdtempSync(join(tmpdir(), 'live-speech-'));
  const aiffPath = join(directory, 'speech.aiff');
  const mp3Path = join(directory, 'speech.mp3');
  execFileSync('say', ['-v', LIVE_SPEECH_VOICE, '-o', aiffPath, LIVE_SPEECH_TEXT]);
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-i',
    aiffPath,
    '-ac',
    '1',
    '-ar',
    String(LIVE_SPEECH_SAMPLE_RATE),
    mp3Path,
  ]);
  return readFileSync(mp3Path).toString('base64');
}

function silentWavBase64(): string {
  const sampleCount = LIVE_WAV_SAMPLE_RATE * LIVE_WAV_SECONDS;
  const dataBytes = sampleCount * BYTES_PER_SAMPLE * CHANNELS;
  const wav = Buffer.alloc(WAV_HEADER_BYTES + dataBytes);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(CHANNELS, 22);
  wav.writeUInt32LE(LIVE_WAV_SAMPLE_RATE, 24);
  wav.writeUInt32LE(LIVE_WAV_SAMPLE_RATE * BYTES_PER_SAMPLE * CHANNELS, 28);
  wav.writeUInt16LE(BYTES_PER_SAMPLE * CHANNELS, 32);
  wav.writeUInt16LE(BYTES_PER_SAMPLE * 8, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(dataBytes, 40);
  return wav.toString('base64');
}

describe('live Workers AI contract', () => {
  it('embeds three short texts with bge-m3 at the source dimension', async () => {
    const result = await runModel<{ data: number[][] }>({
      model: SOURCE_EMBEDDING_MODEL,
      body: { text: ['primeiro trecho', 'segundo trecho', 'terceiro trecho'] },
    });
    expect(result.data).toHaveLength(3);
    result.data.forEach((vector) => expect(vector).toHaveLength(SOURCE_EMBEDDING_DIMENSION));
  });

  it('converts a tiny PDF to markdown', async () => {
    const result = await convertToMarkdown({
      bytes: new TextEncoder().encode(LIVE_PDF_BYTES_TEXT),
      mime: PDF_MIME,
      fileName: 'contract.pdf',
    });
    expect(result.length).toBeGreaterThan(0);
    expect(typeof result[0]?.data).toBe('string');
  });

  it('converts a tiny PPTX to markdown and keeps its slide text', async () => {
    const result = await convertToMarkdown({
      bytes: Buffer.from(LIVE_PPTX_BASE64, 'base64'),
      mime: PPTX_MIME,
      fileName: 'deck.pptx',
    });
    expect(result.map((converted) => converted.data).join('\n')).toContain('Marco entregue');
  });

  it('describes a tiny image with the vision model', async () => {
    const result = await runModel<{ choices: { message?: { content: string | null } }[] }>({
      model: MEDIA_VISION_MODEL,
      body: {
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'Descreva a imagem em uma palavra.' },
              { type: 'image_url', image_url: { url: `data:image/png;base64,${LIVE_PNG_BASE64}` } },
            ],
          },
        ],
        max_completion_tokens: 64,
      },
    });
    expect(Array.isArray(result.choices)).toBe(true);
  });

  it('transcribes a spoken speech chunk with whisper and finds the spoken word', async () => {
    const result = await runModel<{ text?: string }>({
      model: MEDIA_TRANSCRIPTION_MODEL,
      body: { audio: spokenMp3Base64(), language: 'pt' },
    });
    expect(result.text).toMatch(new RegExp(LIVE_SPEECH_WORD, 'i'));
  });

  it('transcribes two seconds of synthetic silence with whisper', async () => {
    const result = await runModel<{ text?: string }>({
      model: MEDIA_TRANSCRIPTION_MODEL,
      body: { audio: silentWavBase64(), language: 'pt' },
    });
    expect(typeof result.text).toBe('string');
  });
});
