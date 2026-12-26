import { ExtractionOutcome, MediaKind, TEXT_LAYER_MIME } from '@akasha/core';
import { describe, expect, it } from 'vitest';
import { testPortsOf } from './test-ports';

const { plainTextExtractor } = testPortsOf().extraction;

const CHAT = '01/12/2026, 10:00 - Maria: Oi\nisso é um teste\n01/12/2026, 10:01 - João: Certo\n';

describe('plain text extraction', () => {
  it('formats a WhatsApp chat by its content, so a loose chat file reads as one message per line with its date and author', async () => {
    const extraction = await plainTextExtractor().extract({
      bytes: new TextEncoder().encode(CHAT).buffer,
      mime: TEXT_LAYER_MIME,
      kind: MediaKind.Text,
      name: 'Conversa do WhatsApp.txt',
    });
    expect(extraction).toEqual({
      outcome: ExtractionOutcome.Text,
      text: '[01/12/2026, 10:00] Maria: Oi isso é um teste\n[01/12/2026, 10:01] João: Certo',
    });
  });

  it('keeps a text that is not a chat as it is', async () => {
    const extraction = await plainTextExtractor().extract({
      bytes: new TextEncoder().encode('Anotação da reunião').buffer,
      mime: TEXT_LAYER_MIME,
      kind: MediaKind.Text,
      name: 'nota.txt',
    });
    expect(extraction).toEqual({ outcome: ExtractionOutcome.Text, text: 'Anotação da reunião' });
  });
});
