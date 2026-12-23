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
  DryRunPrefix = 'dryRunPrefix',
  RestoreSummary = 'restoreSummary',
  RestoreMediaMissing = 'restoreMediaMissing',
  RestoreRestored = 'restoreRestored',
  ImportSummary = 'importSummary',
  ImportCost = 'importCost',
  ImportCounts = 'importCounts',
  ImportBoxes = 'importBoxes',
  ImportAttachments = 'importAttachments',
  ImportAttachable = 'importAttachable',
  ImportBoxDiffers = 'importBoxDiffers',
  ImportMoved = 'importMoved',
  ImportRenditionFailed = 'importRenditionFailed',
  ImportAttachFailed = 'importAttachFailed',
  ImportNotAttached = 'importNotAttached',
  ImportRefusedOnItem = 'importRefusedOnItem',
  ImportRefusedFor = 'importRefusedFor',
  ImportFailedItem = 'importFailedItem',
  ImportFailedFor = 'importFailedFor',
  ExtractionRetry = 'extractionRetry',
  ExtractionSummary = 'extractionSummary',
  ExtractionAwaitingAttachment = 'extractionAwaitingAttachment',
  ExtractionPending = 'extractionPending',
  ExtractionItem = 'extractionItem',
  ExtractionHold = 'extractionHold',
  NoReasonGiven = 'noReasonGiven',
  NoVisibleBoxFits = 'noVisibleBoxFits',
  VerifyDry = 'verifyDry',
  VerifyDone = 'verifyDone',
  MoveSummary = 'moveSummary',
  WatchFolderSeen = 'watchFolderSeen',
  WatchPending = 'watchPending',
  WatchCycleDone = 'watchCycleDone',
  WatchAdded = 'watchAdded',
  WhoamiRole = 'whoamiRole',
  WhoamiBoxes = 'whoamiBoxes',
  ExportDone = 'exportDone',
  FallbackNote = 'fallbackNote',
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
  [OutputTextKey.DryRunPrefix]: 'Dry run: ',
  [OutputTextKey.RestoreSummary]:
    '{prefix}{records} records, {batches} batches, {alreadyDone} already done, {mediaToUpload} media files to upload',
  [OutputTextKey.RestoreMediaMissing]:
    '{mediaMissing} media files are not in the export; the records point to them but the files stay missing',
  [OutputTextKey.RestoreRestored]: 'restored {restored} records',
  [OutputTextKey.ImportSummary]:
    '{prefix}{planned} items, {alreadyDone} already done, {batches} batches, {mediaToUpload} media files to upload',
  [OutputTextKey.ImportCost]: '{prefix}estimated verification cost US${cost}',
  [OutputTextKey.ImportCounts]:
    'created {created}, created with exceptions {withExceptions}, skipped {skipped}, superseded {superseded}, moved {moved}, failed {failed}',
  [OutputTextKey.ImportBoxes]: 'boxes created {boxesCreated}, different from the boxes file {boxesDiffering}',
  [OutputTextKey.ImportAttachments]:
    'attached {attached} of {attachable} items, rendition failures {renditionFailures}, attach failures {attachFailures}',
  [OutputTextKey.ImportAttachable]: '{prefix}{attachable} items to attach renditions and media',
  [OutputTextKey.ImportBoxDiffers]: 'box differs, left unchanged: {difference}',
  [OutputTextKey.ImportMoved]: 'moved {reference}: {from} -> {to}',
  [OutputTextKey.ImportRenditionFailed]: 'rendition failed for media {sha256}: {reason}',
  [OutputTextKey.ImportAttachFailed]: 'attach failed for {reference}: {reason}',
  [OutputTextKey.ImportNotAttached]: 'not attached {reference}: its content is already registered under another reference',
  [OutputTextKey.ImportRefusedOnItem]: 'refused media on an item: {reason}',
  [OutputTextKey.ImportRefusedFor]: 'refused media for {reference}: {reason}',
  [OutputTextKey.ImportFailedItem]: 'failed item: {reason}',
  [OutputTextKey.ImportFailedFor]: 'failed {reference}: {reason}',
  [OutputTextKey.ExtractionRetry]: 'queued {retried} failed media jobs for another attempt',
  [OutputTextKey.ExtractionSummary]: 'extraction: {counts}, awaiting attachment {awaiting}',
  [OutputTextKey.ExtractionAwaitingAttachment]: 'awaiting attachment {sourceId} {sha256}: its full text is not attached yet',
  [OutputTextKey.ExtractionPending]: 'pending {sourceId} {sha256} {mime}: {reason}, next attempt {nextAttemptAt}',
  [OutputTextKey.ExtractionItem]: '{status} {sourceId} {sha256} {mime}: {reason}',
  [OutputTextKey.ExtractionHold]: '; box {currentBox}, floor {floor}, box that fits: {fitting}',
  [OutputTextKey.NoReasonGiven]: 'no reason given',
  [OutputTextKey.NoVisibleBoxFits]: 'no visible box fits',
  [OutputTextKey.VerifyDry]: '{prefix}{sources} sources to verify, estimated cost US${cost}',
  [OutputTextKey.VerifyDone]: 'verified {verified} of {sources} sources, {unavailable} unavailable and left for the next run',
  [OutputTextKey.MoveSummary]: 'moved {moved}, {unchanged} already in the box, {failed} failed',
  [OutputTextKey.WatchFolderSeen]: '{folder} -> box {box}: {seen} files seen',
  [OutputTextKey.WatchPending]: '{pending} not-imported pending report',
  [OutputTextKey.WatchCycleDone]: 'watch cycle done for {folders} folders',
  [OutputTextKey.WatchAdded]: 'watching {folder} into box {box}',
  [OutputTextKey.WhoamiRole]: 'role: {role} ({scope})',
  [OutputTextKey.WhoamiBoxes]: '{boxes} boxes visible, {pending} waiting for enrichment',
  [OutputTextKey.ExportDone]: 'exported {files} files to {directory}',
  [OutputTextKey.FallbackNote]: 'no text for {locale}, showing English',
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
  [OutputTextKey.DryRunPrefix]: 'Simulação: ',
  [OutputTextKey.RestoreSummary]:
    '{prefix}{records} registros, {batches} lotes, {alreadyDone} já feitos, {mediaToUpload} arquivos de mídia para enviar',
  [OutputTextKey.RestoreMediaMissing]:
    '{mediaMissing} arquivos de mídia não estão na exportação; os registros apontam para eles, mas os arquivos continuam faltando',
  [OutputTextKey.RestoreRestored]: 'registros restaurados: {restored}',
  [OutputTextKey.ImportSummary]:
    '{prefix}{planned} itens, {alreadyDone} já feitos, {batches} lotes, {mediaToUpload} arquivos de mídia para enviar',
  [OutputTextKey.ImportCost]: '{prefix}custo estimado de verificação US${cost}',
  [OutputTextKey.ImportCounts]:
    'criados {created}, criados com ressalvas {withExceptions}, pulados {skipped}, substituídos {superseded}, movidos {moved}, falhas {failed}',
  [OutputTextKey.ImportBoxes]: 'caixas criadas {boxesCreated}, diferentes do arquivo de caixas {boxesDiffering}',
  [OutputTextKey.ImportAttachments]:
    'anexados {attached} de {attachable} itens, falhas de renderização {renditionFailures}, falhas de anexo {attachFailures}',
  [OutputTextKey.ImportAttachable]: '{prefix}{attachable} itens para anexar renderizações e mídia',
  [OutputTextKey.ImportBoxDiffers]: 'caixa diferente, mantida sem mudança: {difference}',
  [OutputTextKey.ImportMoved]: 'movido {reference}: {from} -> {to}',
  [OutputTextKey.ImportRenditionFailed]: 'renderização falhou para a mídia {sha256}: {reason}',
  [OutputTextKey.ImportAttachFailed]: 'anexo falhou para {reference}: {reason}',
  [OutputTextKey.ImportNotAttached]: 'não anexado {reference}: o conteúdo já está registrado sob outra referência',
  [OutputTextKey.ImportRefusedOnItem]: 'mídia recusada em um item: {reason}',
  [OutputTextKey.ImportRefusedFor]: 'mídia recusada para {reference}: {reason}',
  [OutputTextKey.ImportFailedItem]: 'item falhou: {reason}',
  [OutputTextKey.ImportFailedFor]: 'falhou {reference}: {reason}',
  [OutputTextKey.ExtractionRetry]: '{retried} jobs de mídia com falha na fila para nova tentativa',
  [OutputTextKey.ExtractionSummary]: 'extração: {counts}, aguardando anexo {awaiting}',
  [OutputTextKey.ExtractionAwaitingAttachment]: 'aguardando anexo {sourceId} {sha256}: o texto completo ainda não está anexado',
  [OutputTextKey.ExtractionPending]: 'pendente {sourceId} {sha256} {mime}: {reason}, próxima tentativa {nextAttemptAt}',
  [OutputTextKey.ExtractionItem]: '{status} {sourceId} {sha256} {mime}: {reason}',
  [OutputTextKey.ExtractionHold]: '; caixa {currentBox}, piso {floor}, caixa que cabe: {fitting}',
  [OutputTextKey.NoReasonGiven]: 'nenhum motivo informado',
  [OutputTextKey.NoVisibleBoxFits]: 'nenhuma caixa visível cabe',
  [OutputTextKey.VerifyDry]: '{prefix}{sources} fontes para verificar, custo estimado US${cost}',
  [OutputTextKey.VerifyDone]: 'verificadas {verified} de {sources} fontes, {unavailable} indisponíveis e deixadas para a próxima execução',
  [OutputTextKey.MoveSummary]: 'movidos {moved}, {unchanged} já estavam na caixa, {failed} falharam',
  [OutputTextKey.WatchFolderSeen]: '{folder} -> caixa {box}: {seen} arquivos vistos',
  [OutputTextKey.WatchPending]: 'relatório pendente de não importados: {pending}',
  [OutputTextKey.WatchCycleDone]: 'ciclo de observação concluído para {folders} pastas',
  [OutputTextKey.WatchAdded]: 'observando {folder} para a caixa {box}',
  [OutputTextKey.WhoamiRole]: 'papel: {role} ({scope})',
  [OutputTextKey.WhoamiBoxes]: '{boxes} caixas visíveis, {pending} aguardando enriquecimento',
  [OutputTextKey.ExportDone]: 'exportados {files} arquivos para {directory}',
  [OutputTextKey.FallbackNote]: 'sem texto para {locale}, mostrando inglês',
};

const TEMPLATE_PLACEHOLDER_PATTERN = /\{(\w+)\}/g;

const TEXTS_BY_LOCALE: Record<string, OutputTexts | undefined> = { [DEFAULT_LOCALE]: ENGLISH_TEXTS, [PORTUGUESE_LOCALE]: PORTUGUESE_TEXTS };

export function outputTemplateOf({
  key,
  locale,
  values,
}: {
  key: OutputTextKey;
  locale: string;
  values: Record<string, string | number>;
}): OutputText {
  const output = outputTextOf({ key, locale });
  return {
    ...output,
    text: output.text.replace(TEMPLATE_PLACEHOLDER_PATTERN, (_match, name: string) => placeholderValueOf({ values, name })),
  };
}

function placeholderValueOf({ values, name }: { values: Record<string, string | number>; name: string }): string {
  const value = values[name];
  if (value === undefined) throw new Error(`The output text has no value for {${name}}`);
  return String(value);
}

export function outputTextOf({ key, locale }: { key: OutputTextKey; locale: string }): OutputText {
  const texts = TEXTS_BY_LOCALE[locale];
  if (texts !== undefined) return { text: texts[key], usedLocale: locale, reason: null };
  return { text: ENGLISH_TEXTS[key], usedLocale: DEFAULT_LOCALE, reason: OutputFallbackReason.NoTextForLocale };
}
