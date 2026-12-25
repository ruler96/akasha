
export type EmailPart = { mime: string; charset: string; filename: string | null; isAttachment: boolean; bytes: ArrayBuffer };

export type ParsedEmail = { headers: Record<string, string>; parts: EmailPart[] };
