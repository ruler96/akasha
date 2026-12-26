export type EmailPart = { mime: string; charset: string; filename: string | null; isAttachment: boolean; bytes: ArrayBuffer };

export type ParsedEmail = { headers: Record<string, string>; parts: EmailPart[] };

export type Entity = { headers: Record<string, string>; body: string };

export type Parameters = Record<string, string | undefined>;
