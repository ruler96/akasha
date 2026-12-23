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
  ApprovalWarning = 'approvalWarning',
  RoleLabel = 'roleLabel',
  BoxesLabel = 'boxesLabel',
  UnnamedAppLabel = 'unnamedAppLabel',
  DeclaredAppNameSuffix = 'declaredAppNameSuffix',
  AllNonRestrictedBoxesText = 'allNonRestrictedBoxesText',
  OwnerAllBoxesText = 'ownerAllBoxesText',
  ApproveButton = 'approveButton',
  AccessUpdatedTitle = 'accessUpdatedTitle',
  AccessUpdatedBody = 'accessUpdatedBody',
  ApprovalRefused = 'approvalRefused',
  LanguageLabel = 'languageLabel',
  TimeZoneLabel = 'timeZoneLabel',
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
  [OutputTextKey.ApprovalWarning]: 'Only continue if you just asked your AI app to change the boxes it can reach.',
  [OutputTextKey.RoleLabel]: 'Role',
  [OutputTextKey.BoxesLabel]: 'Boxes this connection will reach',
  [OutputTextKey.UnnamedAppLabel]: 'Unnamed app',
  [OutputTextKey.DeclaredAppNameSuffix]: ' (name declared by the app)',
  [OutputTextKey.AllNonRestrictedBoxesText]: 'Every non-restricted box this role allows',
  [OutputTextKey.OwnerAllBoxesText]:
    'Every box, including restricted boxes, and the account-wide owner tools (export, import, connections, passkeys)',
  [OutputTextKey.ApproveButton]: 'Approve with your passkey',
  [OutputTextKey.AccessUpdatedTitle]: 'Access updated',
  [OutputTextKey.AccessUpdatedBody]: 'You can return to your AI app.',
  [OutputTextKey.ApprovalRefused]: 'The approval was refused. Check the link and try again with your passkey.',
  [OutputTextKey.LanguageLabel]: 'Language',
  [OutputTextKey.TimeZoneLabel]: 'Time zone',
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
  [OutputTextKey.ApprovalWarning]: 'Continue só se você acabou de pedir ao seu app de IA para mudar as caixas que ele pode acessar.',
  [OutputTextKey.RoleLabel]: 'Papel',
  [OutputTextKey.BoxesLabel]: 'Caixas que esta conexão vai acessar',
  [OutputTextKey.UnnamedAppLabel]: 'App sem nome',
  [OutputTextKey.DeclaredAppNameSuffix]: ' (nome declarado pelo app)',
  [OutputTextKey.AllNonRestrictedBoxesText]: 'Todas as caixas não restritas que este papel permite',
  [OutputTextKey.OwnerAllBoxesText]:
    'Todas as caixas, incluindo as restritas, e as ferramentas da conta do dono (exportar, importar, conexões, chaves de acesso)',
  [OutputTextKey.ApproveButton]: 'Aprovar com sua chave de acesso',
  [OutputTextKey.AccessUpdatedTitle]: 'Acesso atualizado',
  [OutputTextKey.AccessUpdatedBody]: 'Você pode voltar ao seu app de IA.',
  [OutputTextKey.ApprovalRefused]: 'A aprovação foi recusada. Confira o link e tente de novo com sua chave de acesso.',
  [OutputTextKey.LanguageLabel]: 'Idioma',
  [OutputTextKey.TimeZoneLabel]: 'Fuso horário',
};

const TEXTS_BY_LOCALE: Record<string, OutputTexts | undefined> = { [DEFAULT_LOCALE]: ENGLISH_TEXTS, [PORTUGUESE_LOCALE]: PORTUGUESE_TEXTS };

export function outputTextOf({ key, locale }: { key: OutputTextKey; locale: string }): OutputText {
  const texts = TEXTS_BY_LOCALE[locale];
  if (texts !== undefined) return { text: texts[key], usedLocale: locale, reason: null };
  return { text: ENGLISH_TEXTS[key], usedLocale: DEFAULT_LOCALE, reason: OutputFallbackReason.NoTextForLocale };
}
