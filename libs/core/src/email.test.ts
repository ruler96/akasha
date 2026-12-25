import { describe, expect, it } from 'vitest';
import { parseEmailOf } from './email';
import type { EmailPart } from './types/email.types';

function base64Of({ text }: { text: string }): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(text)));
}

function bytesOf({ text }: { text: string }): ArrayBuffer {
  return new TextEncoder().encode(text).buffer;
}

function partAt({ parts, index }: { parts: EmailPart[]; index: number }): EmailPart {
  const part = parts[index];
  if (part === undefined) throw new Error(`no part at ${index}`);
  return part;
}

function textOf({ part }: { part: EmailPart }): string {
  return new TextDecoder(part.charset).decode(part.bytes);
}

describe('parseEmailOf', () => {
  it('reads the from, to, date and subject headers of a plain email', () => {
    const email = parseEmailOf({
      bytes: bytesOf({
        text: 'From: Maria <maria@example.com>\nTo: Dhyego <dhyego@example.com>\nDate: Mon, 01 Dec 2026 10:00:00 +0000\nSubject: Extrato\n\nCorpo do email\n',
      }),
    });
    expect(email.headers).toMatchObject({
      from: 'Maria <maria@example.com>',
      to: 'Dhyego <dhyego@example.com>',
      date: 'Mon, 01 Dec 2026 10:00:00 +0000',
      subject: 'Extrato',
    });
    expect(email.parts.map(({ mime, isAttachment }) => ({ mime, isAttachment }))).toEqual([{ mime: 'text/plain', isAttachment: false }]);
    expect(textOf({ part: partAt({ parts: email.parts, index: 0 }) })).toBe('Corpo do email\n');
  });

  it('decodes an encoded subject and a base64 utf-8 body', () => {
    const body = base64Of({ text: 'Olá, o extrato chegou' });
    const subject = `=?utf-8?B?${base64Of({ text: 'Extrato de dezembro' })}?=`;
    const email = parseEmailOf({
      bytes: bytesOf({
        text: `Subject: ${subject}\nContent-Type: text/plain; charset=utf-8\nContent-Transfer-Encoding: base64\n\n${body}\n`,
      }),
    });
    expect(email.headers.subject).toBe('Extrato de dezembro');
    expect(textOf({ part: partAt({ parts: email.parts, index: 0 }) })).toBe('Olá, o extrato chegou');
  });

  it('reads a folded header as one line', () => {
    const email = parseEmailOf({ bytes: bytesOf({ text: 'Subject: extrato de\n  dezembro\n\ncorpo\n' }) });
    expect(email.headers.subject).toBe('extrato de dezembro');
  });

  it('fails with the charset named when an encoded header declares a charset that does not exist', () => {
    expect(() => parseEmailOf({ bytes: bytesOf({ text: 'Subject: =?x-made-up?Q?Extrato?=\n\ncorpo\n' }) })).toThrow(
      'unknown charset x-made-up',
    );
  });

  it('decodes a quoted-printable body with its declared charset', () => {
    const email = parseEmailOf({
      bytes: bytesOf({
        text: 'Content-Type: text/plain; charset=iso-8859-1\nContent-Transfer-Encoding: quoted-printable\n\nSa=E7ao l=\nonge\n',
      }),
    });
    expect(textOf({ part: partAt({ parts: email.parts, index: 0 }) })).toBe('Saçao longe\n');
  });

  it('keeps the text and html parts of a multipart email, text first, and marks a named pdf as an attachment with its bytes', () => {
    const pdfBase64 = base64Of({ text: '%PDF-1.4 extrato' });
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
    const email = parseEmailOf({ bytes: bytesOf({ text: message }) });
    expect(email.parts.map(({ mime, isAttachment, filename }) => ({ mime, isAttachment, filename }))).toEqual([
      { mime: 'text/plain', isAttachment: false, filename: null },
      { mime: 'text/html', isAttachment: false, filename: null },
      { mime: 'application/pdf', isAttachment: true, filename: 'extrato.pdf' },
    ]);
    expect(textOf({ part: partAt({ parts: email.parts, index: 2 }) })).toBe('%PDF-1.4 extrato');
  });
});
