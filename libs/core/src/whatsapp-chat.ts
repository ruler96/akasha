import type { ChatMessage } from './types/whatsapp-chat.types';
const CHAT_LINE_PATTERN = /^(\d{1,2}\/\d{1,2}\/\d{2,4}, \d{1,2}:\d{2}) - (.*)$/u;
const MESSAGE_JOINER = ' ';
const LINE_SEPARATOR = /\r?\n/u;

function chatMessageOf({ line }: { line: string }): ChatMessage | null {
  const match = CHAT_LINE_PATTERN.exec(line);
  if (match === null) return null;
  const date = match[1];
  const body = match[2];
  if (date === undefined || body === undefined) return null;
  return { date, body };
}

function messagesOf({ lines }: { lines: string[] }): ChatMessage[] {
  return lines.reduce<ChatMessage[]>((messages, line) => {
    const message = chatMessageOf({ line });
    if (message !== null) return [...messages, message];
    const last = messages[messages.length - 1];
    if (last === undefined) return [...messages, { date: null, body: line }];
    return [...messages.slice(0, -1), { ...last, body: `${last.body}${MESSAGE_JOINER}${line}` }];
  }, []);
}

export function normalizeChatText({ text }: { text: string }): string {
  const lines = text.split(LINE_SEPARATOR).filter((line) => line.trim().length > 0);
  const isChat = lines.some((line) => chatMessageOf({ line }) !== null);
  if (!isChat) return text;
  return messagesOf({ lines })
    .map(({ date, body }) => (date === null ? body : `[${date}] ${body}`))
    .join('\n');
}
