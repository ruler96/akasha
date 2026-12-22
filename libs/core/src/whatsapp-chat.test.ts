import { describe, expect, it } from 'vitest';
import { normalizeChatText } from './whatsapp-chat';

describe('normalizeChatText', () => {
  it('joins the lines of a message and keeps its date and author', () => {
    const text = '01/12/2026, 10:00 - Maria: Oi\nisso é um\nteste\n01/12/2026, 10:01 - João: Certo\n';
    expect(normalizeChatText({ text })).toBe('[01/12/2026, 10:00] Maria: Oi isso é um teste\n[01/12/2026, 10:01] João: Certo');
  });

  it('keeps a system line without an author as a dated line', () => {
    const text = '01/12/2026, 10:02 - As mensagens são protegidas com criptografia\n';
    expect(normalizeChatText({ text })).toBe('[01/12/2026, 10:02] As mensagens são protegidas com criptografia');
  });

  it('keeps text that is not a chat export as it is', () => {
    const text = 'Uma nota qualquer\nem duas linhas';
    expect(normalizeChatText({ text })).toBe(text);
  });
});
