export type AnswerPolicy = {
  assertAnswered: ({ response }: { response: Response }) => Promise<void>;
  jsonOf: ({ response, maxBytes }: { response: Response; maxBytes?: number }) => Promise<unknown>;
  toolTextOf: ({ response }: { response: Response }) => Promise<string>;
  answerTextOf: ({ text }: { text: string }) => string;
};
