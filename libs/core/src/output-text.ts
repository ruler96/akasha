import { DEFAULT_LOCALE, PORTUGUESE_LOCALE } from './locale';

export enum OutputTextKey {
  SignInTitle = 'signInTitle',
  SignInHeading = 'signInHeading',
  AppNameLabel = 'appNameLabel',
  ClientIdLabel = 'clientIdLabel',
  ResourceLabel = 'resourceLabel',
  ReturnsTo = 'returnsTo',
  InviteTitle = 'inviteTitle',
  InvalidInviteTitle = 'invalidInviteTitle',
  ApproveTitle = 'approveTitle',
  InvalidApprovalTitle = 'invalidApprovalTitle',
  InvalidInviteBody = 'invalidInviteBody',
  InvalidApprovalBody = 'invalidApprovalBody',
}

export enum OutputFallbackReason {
  NoTextForLocale = 'no-text-for-locale',
}

export type OutputText = { text: string; usedLocale: string; reason: OutputFallbackReason | null };

type OutputTexts = Record<OutputTextKey, string>;

const ENGLISH_TEXTS: OutputTexts = {
  [OutputTextKey.SignInTitle]: 'Sign in to akasha',
  [OutputTextKey.SignInHeading]: 'Sign in with your passkey',
  [OutputTextKey.AppNameLabel]: 'App name',
  [OutputTextKey.ClientIdLabel]: 'Client ID',
  [OutputTextKey.ResourceLabel]: 'Resource',
  [OutputTextKey.ReturnsTo]: 'Returns to',
  [OutputTextKey.InviteTitle]: 'Create your passkey',
  [OutputTextKey.InvalidInviteTitle]: 'Invite not valid',
  [OutputTextKey.ApproveTitle]: 'Approve box access',
  [OutputTextKey.InvalidApprovalTitle]: 'Approval not valid',
  [OutputTextKey.InvalidInviteBody]: 'This invite link is not valid. Ask the person who invited you for a new one.',
  [OutputTextKey.InvalidApprovalBody]: 'This approval link is not valid. Ask your AI app for a new one.',
};

const PORTUGUESE_TEXTS: OutputTexts = {
  [OutputTextKey.SignInTitle]: 'Entrar no akasha',
  [OutputTextKey.SignInHeading]: 'Entre com sua chave de acesso',
  [OutputTextKey.AppNameLabel]: 'Nome do app',
  [OutputTextKey.ClientIdLabel]: 'ID do cliente',
  [OutputTextKey.ResourceLabel]: 'Recurso',
  [OutputTextKey.ReturnsTo]: 'Volta para',
  [OutputTextKey.InviteTitle]: 'Crie sua chave de acesso',
  [OutputTextKey.InvalidInviteTitle]: 'Convite inválido',
  [OutputTextKey.ApproveTitle]: 'Aprovar acesso à caixa',
  [OutputTextKey.InvalidApprovalTitle]: 'Aprovação inválida',
  [OutputTextKey.InvalidInviteBody]: 'Este link de convite não é válido. Peça para quem te convidou um novo.',
  [OutputTextKey.InvalidApprovalBody]: 'Este link de aprovação não é válido. Peça um novo ao seu app de IA.',
};

const TEXTS_BY_LOCALE: Record<string, OutputTexts | undefined> = { [DEFAULT_LOCALE]: ENGLISH_TEXTS, [PORTUGUESE_LOCALE]: PORTUGUESE_TEXTS };

export function outputTextOf({ key, locale }: { key: OutputTextKey; locale: string }): OutputText {
  const texts = TEXTS_BY_LOCALE[locale];
  if (texts !== undefined) return { text: texts[key], usedLocale: locale, reason: null };
  return { text: ENGLISH_TEXTS[key], usedLocale: DEFAULT_LOCALE, reason: OutputFallbackReason.NoTextForLocale };
}
