import { describe, expect, it } from 'vitest';
import { parseEmailOf } from './email';

const encoder = new TextEncoder();

function bytesOf(text: string): ArrayBuffer {
  return encoder.encode(text).buffer;
}

function decodedTextOf({ bytes }: { bytes: ArrayBuffer }): string {
  return new TextDecoder().decode(bytes);
}

describe('parseEmailOf', () => {
  it('reads the from, to, date and subject headers of a plain email', () => {
    const email = parseEmailOf({
      bytes: bytesOf('From: Maria <maria@example.com>\nTo: Dhyego <dhyego@example.com>\nDate: Mon, 01 Dec 2026 10:00:00 +0000\nSubject: Extrato\n\nCorpo do email\n'),
    });
    expect(email.headers).toMatchObject({
      from: 'Maria <maria@example.com>',
      to: 'Dhyego <dhyego@example.com>',
      date: 'Mon, 01 Dec 2026 10:00:00 +0000',
      subject: 'Extrato',
    });
    expect(email.parts.map(({ mime, isAttachment }) => ({ mime, isAttachment }))).toEqual([{ mime: 'text/plain', isAttachment: false }]);
    expect(decodedTextOf({ bytes: email.parts[0]?.bytes ?? new ArrayBuffer(0) })).toContain('Corpo do email');
  });

  it('decodes an encoded subject and a base64 utf-8 body', () => {
    const body = Buffer.from('Olá, o extrato chegou', 'utf-8').toString('base64');
    const subject = `=?utf-8?B?${Buffer.from('Extrato de dezembro', 'utf-8').toString('base64')}?=`;
    const email = parseEmailOf({
      bytes: bytesOf(`Subject: ${subject}\nContent-Type: text/plain; charset=utf-8\nContent-Transfer-Encoding: base64\n\n${body}\n`),
    });
    expect(email.headers.subject).toBe('Extrato de dezembro');
    expect(decodedTextOf({ bytes: email.parts[0]?.bytes ?? new ArrayBuffer(0) })).toBe('Olá, o extrato chegou\n');
  });

  it('reads a folded header as one line', () => {
    const email = parseEmailOf({ bytes: bytesOf('Subject: extrato de\n  dezembro\n\ncorpo\n') });
    expect(email.headers.subject).toBe('extrato de dezembro');
  });

  it('decodes a quoted-printable body with its declared charset', () => {
    const email = parseEmailOf({
      bytes: bytesOf('Content-Type: text/plain; charset=iso-8859-1\nContent-Transfer-Encoding: quoted-printable\n\nSa=E7ao l=\nonge\n'),
    });
    expect(new TextDecoder('iso-8859-1').decode(email.parts[0]?.bytes ?? new ArrayBuffer(0))).toBe('Sação longe\n');
  });

  it('keeps the text and html parts of a multipart email, text first, and marks a named pdf as an attachment with its bytes', () => {
    const pdfBase64 = Buffer.from('%PDF-1.4 extrato', 'utf-8').toString('base64');
    const message = [
      'Subject: Extrato',
      'Content-Type: multipart/mixed; boundary="outer"',
      '',
      '--outer',
      'Content-Type: multipart/alternative; boundary="inner"',
      '',
      '--inner',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Texto do extrato',
      '--inner',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>Texto do extrato</p>',
      '--inner--',
      '--outer',
      'Content-Type: application/pdf; name="extrato.pdf"',
      'Content-Disposition: attachment; filename="extrato.pdf"',
      'Content-Transfer-Encoding: base64',
      '',
      pdfBase64,
      '--outer--',
      '',
    ].join('\n');
    const email = parseEmailOf({ bytes: bytesOf(message) });
    expect(email.parts.map(({ mime, isAttachment, filename }) => ({ mime, isAttachment, filename }))).toEqual([
      { mime: 'text/plain', isAttachment: false, filename: null },
      { mime: 'text/html', isAttachment: false, filename: null },
      { mime: 'application/pdf', isAttachment: true, filename: 'extrato.pdf' },
    ]);
    expect(decodedTextOf({ bytes: email.parts[2]?.bytes ?? new ArrayBuffer(0) })).toBe('%PDF-1.4 extrato');
  });
});
