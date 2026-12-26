export type ToolOutcome = { isError: boolean; texts: string[] };

export type ProtocolResponse = { result: { isError?: boolean; content: { text: string }[] } };
