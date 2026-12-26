import { describe, expect, it } from 'vitest';
import { MEMORY_PROTOCOL } from './prompts/memory-protocol.prompt';
import { OutputFallbackReason, OutputTextKey, outputTemplateOf, outputTextOf } from './output-text';

const ENGLISH_LOCALE = 'en-US';
const UNCATALOGUED_LOCALE = 'fr-FR';

describe('the output text catalogue', () => {
  it('returns the English text, with no fallback reason, for a locale that has a catalogue', () => {
    expect(outputTextOf({ key: OutputTextKey.SignInHeading, locale: ENGLISH_LOCALE })).toEqual({
      text: 'Sign in with your passkey',
      usedLocale: ENGLISH_LOCALE,
      reason: null,
    });
  });

  it('returns the Portuguese text, with no fallback reason, for pt-BR', () => {
    expect(outputTextOf({ key: OutputTextKey.SignInHeading, locale: 'pt-BR' })).toEqual({
      text: 'Entre com sua chave de acesso',
      usedLocale: 'pt-BR',
      reason: null,
    });
  });

  it('returns the English text and records no-text-for-locale when the locale has no catalogue', () => {
    expect(outputTextOf({ key: OutputTextKey.SignInHeading, locale: UNCATALOGUED_LOCALE })).toEqual({
      text: 'Sign in with your passkey',
      usedLocale: ENGLISH_LOCALE,
      reason: OutputFallbackReason.NoTextForLocale,
    });
  });

  it('never returns the protocol text, which models read and which stays English', () => {
    const everyText = Object.values(OutputTextKey).flatMap((key) => [
      outputTextOf({ key, locale: ENGLISH_LOCALE }).text,
      outputTextOf({ key, locale: UNCATALOGUED_LOCALE }).text,
    ]);
    expect(everyText).not.toContain(MEMORY_PROTOCOL);
  });

  it('fills the named values of a template in English and in Portuguese', () => {
    expect(
      outputTemplateOf({ key: OutputTextKey.VerifyDone, locale: ENGLISH_LOCALE, values: { verified: 2, sources: 3, unavailable: 1 } }),
    ).toEqual({
      text: 'verified 2 of 3 sources, 1 unavailable and left for the next run',
      usedLocale: ENGLISH_LOCALE,
      reason: null,
    });
    expect(
      outputTemplateOf({ key: OutputTextKey.VerifyDone, locale: 'pt-BR', values: { verified: 2, sources: 3, unavailable: 1 } }),
    ).toEqual({
      text: 'verificadas 2 de 3 fontes, 1 indisponíveis e deixadas para a próxima execução',
      usedLocale: 'pt-BR',
      reason: null,
    });
  });

  it('records no-text-for-locale on a template for a locale with no catalogue, filled in English', () => {
    expect(outputTemplateOf({ key: OutputTextKey.MoveSummary, locale: 'fr-FR', values: { moved: 1, unchanged: 0, failed: 0 } })).toEqual({
      text: 'moved 1, 0 already in the box, 0 failed',
      usedLocale: ENGLISH_LOCALE,
      reason: OutputFallbackReason.NoTextForLocale,
    });
  });

  it('throws when a template value is missing, instead of printing undefined', () => {
    expect(() => outputTemplateOf({ key: OutputTextKey.MoveSummary, locale: ENGLISH_LOCALE, values: { moved: 1 } })).toThrow(
      'The output text has no value for {unchanged}',
    );
  });
});

const TEMPLATE_CASES: [OutputTextKey, Record<string, string>, string, string][] = [
  [
    OutputTextKey.ExportExcessRecords,
    { kinds: 'kinds-sample' },
    'Export received more records of a kind than the server announced: kinds-sample',
    'A exportação recebeu mais registros de um tipo do que o servidor anunciou: kinds-sample',
  ],
  [
    OutputTextKey.RestoreRefused,
    { reason: 'reason-sample' },
    'The restore was refused and discarded: reason-sample; run the same restore command again to start it over',
    'A restauração foi recusada e descartada: reason-sample; rode o mesmo comando de restauração de novo para começar do zero',
  ],
  [
    OutputTextKey.ExportIncomplete,
    { received: 'received-sample', announced: 'announced-sample' },
    'Export is incomplete: received received-sample records, the server announced announced-sample',
    'A exportação está incompleta: recebidos received-sample registros, o servidor anunciou announced-sample',
  ],
  [
    OutputTextKey.ExportDirectoryNotEmpty,
    { directory: 'directory-sample' },
    'directory-sample is not empty; pass --force to replace it',
    'directory-sample não está vazio; use --force para substituí-lo',
  ],
  [OutputTextKey.ExportBoxMissing, { id: 'id-sample' }, 'Box id-sample is not in the export', 'A caixa id-sample não está na exportação'],
  [
    OutputTextKey.ImportCostAboveCap,
    { cost: 'cost-sample', cap: 'cap-sample' },
    'Estimated verification cost US$cost-sample is above --max-verify-usd cap-sample; nothing was sent',
    'O custo estimado de verificação US$cost-sample está acima de --max-verify-usd cap-sample; nada foi enviado',
  ],
  [OutputTextKey.ImportPlanProblems, { lines: 'lines-sample' }, 'lines-sample', 'lines-sample'],
  [
    OutputTextKey.ImportPlanLine,
    { lineNumber: 'lineNumber-sample', reason: 'reason-sample' },
    'Plan line lineNumber-sample: reason-sample',
    'Linha lineNumber-sample do plano: reason-sample',
  ],
  [OutputTextKey.FileEmpty, { path: 'path-sample' }, 'path-sample is empty', 'path-sample está vazio'],
  [
    OutputTextKey.FileTooLarge,
    { path: 'path-sample', bytes: 'bytes-sample' },
    'path-sample is larger than bytes-sample bytes',
    'path-sample é maior que bytes-sample bytes',
  ],
  [
    OutputTextKey.FileNotUtf8,
    { path: 'path-sample' },
    'path-sample is not UTF-8 text: save it as UTF-8 and run the import again',
    'path-sample não é texto UTF-8: salve como UTF-8 e rode a importação de novo',
  ],
  [
    OutputTextKey.BoxDifferenceDomain,
    { existing: 'existing-sample', expected: 'expected-sample' },
    'domain existing-sample instead of expected-sample',
    'domínio existing-sample em vez de expected-sample',
  ],
  [
    OutputTextKey.BoxDifferenceSensitivity,
    { existing: 'existing-sample', expected: 'expected-sample' },
    'sensitivity existing-sample instead of expected-sample',
    'sensibilidade existing-sample em vez de expected-sample',
  ],
  [
    OutputTextKey.BoxDifferenceRestricted,
    { existing: 'existing-sample', expected: 'expected-sample' },
    'restricted existing-sample instead of expected-sample',
    'restrita existing-sample em vez de expected-sample',
  ],
  [
    OutputTextKey.MediaNotOnDisk,
    { sha256: 'sha256-sample' },
    'media sha256-sample is not on disk',
    'a mídia sha256-sample não está no disco',
  ],
  [OutputTextKey.MediaArrivedEmpty, { sha256: 'sha256-sample' }, 'Media sha256-sample arrived empty', 'A mídia sha256-sample chegou vazia'],
  [
    OutputTextKey.MediaArrivedAltered,
    { sha256: 'sha256-sample' },
    'Media sha256-sample arrived altered',
    'A mídia sha256-sample chegou alterada',
  ],
  [
    OutputTextKey.EnvironmentVariableNotSet,
    { variable: 'variable-sample' },
    'variable-sample is not set',
    'variable-sample não está definida',
  ],
  [
    OutputTextKey.KeychainReadFailed,
    { status: 'status-sample' },
    'Keychain read failed with status status-sample',
    'A leitura do Keychain falhou com o status status-sample',
  ],
  [
    OutputTextKey.KeychainWriteFailed,
    { status: 'status-sample' },
    'Keychain write failed with status status-sample',
    'A gravação no Keychain falhou com o status status-sample',
  ],
  [
    OutputTextKey.KeychainDeleteFailed,
    { status: 'status-sample' },
    'Keychain delete failed with status status-sample',
    'A exclusão no Keychain falhou com o status status-sample',
  ],
  [
    OutputTextKey.LoginOpening,
    { address: 'address-sample', method: 'method-sample' },
    'Opening address-sample (PKCE method-sample); sign in with your passkey and choose the role',
    'Abrindo address-sample (PKCE method-sample); entre com sua chave de acesso e escolha o papel',
  ],
  [
    OutputTextKey.LoginDone,
    { origin: 'origin-sample' },
    'Signed in to origin-sample; the refresh token is in the macOS Keychain',
    'Conectado a origin-sample; o token de renovação está no Keychain do macOS',
  ],
  [
    OutputTextKey.LogoutDone,
    { url: 'url-sample' },
    'Signed out of url-sample: the Keychain item was deleted',
    'Desconectado de url-sample: o item do Keychain foi apagado',
  ],
  [
    OutputTextKey.SetupToolMissing,
    { tool: 'tool-sample' },
    'tool-sample was not found on the PATH; install it, then run:',
    'tool-sample não foi encontrado no PATH; instale-o e rode:',
  ],
  [
    OutputTextKey.SetupCommandFailed,
    { command: 'command-sample', status: 'status-sample' },
    'command-sample failed with status status-sample',
    'command-sample falhou com o status status-sample',
  ],
  [
    OutputTextKey.SetupPluginInstalled,
    { plugin: 'plugin-sample' },
    'Plugin plugin-sample is installed',
    'O plugin plugin-sample está instalado',
  ],
  [OutputTextKey.SignInRefused, { reason: 'reason-sample' }, 'Sign-in refused: reason-sample', 'Entrada recusada: reason-sample'],
  [
    OutputTextKey.SessionLogNotWritten,
    { reason: 'reason-sample' },
    'session log not written: reason-sample',
    'log da sessão não gravado: reason-sample',
  ],
  [
    OutputTextKey.LaunchctlBootoutFailed,
    { stderr: 'stderr-sample' },
    'launchctl bootout failed: stderr-sample',
    'launchctl bootout falhou: stderr-sample',
  ],
  [
    OutputTextKey.LaunchctlBootstrapFailed,
    { stderr: 'stderr-sample', domain: 'domain-sample', path: 'path-sample' },
    'launchctl bootstrap failed: stderr-sample. Load it by hand with: launchctl bootstrap domain-sample path-sample',
    'launchctl bootstrap falhou: stderr-sample. Carregue à mão com: launchctl bootstrap domain-sample path-sample',
  ],
  [
    OutputTextKey.WatchAgentLoaded,
    { label: 'label-sample', path: 'path-sample' },
    'loaded label-sample from path-sample',
    'label-sample carregado de path-sample',
  ],
  [
    OutputTextKey.WatchAlreadyWatched,
    { folder: 'folder-sample', box: 'box-sample' },
    'folder-sample is already watched into box box-sample',
    'folder-sample já é observada para a caixa box-sample',
  ],
  [
    OutputTextKey.WatchRecordFailed,
    { pending: 'pending-sample', reason: 'reason-sample' },
    'pending-sample not-imported pending report could not be sent to akasha: reason-sample. It is kept in watch state and retried on the next cycle.',
    'O relatório pendente de não importados (pending-sample) não pôde ser enviado ao akasha: reason-sample. Ele fica guardado no estado da observação e é tentado de novo no próximo ciclo.',
  ],
  [
    OutputTextKey.WatchFileNotIdentified,
    { sha256: 'sha256-sample' },
    'no identified watched file has sha256 sha256-sample',
    'nenhum arquivo observado identificado tem sha256 sha256-sample',
  ],
  [OutputTextKey.SpawnError, { detail: 'detail-sample' }, 'spawn error detail-sample', 'erro ao iniciar o processo detail-sample'],
  [OutputTextKey.SpawnKilled, { signal: 'signal-sample' }, 'killed by signal-sample', 'encerrado por signal-sample'],
  [OutputTextKey.SpawnExit, { status: 'status-sample' }, 'exit status-sample', 'saída status-sample'],
  [
    OutputTextKey.ProgressLine,
    { label: 'label-sample', phase: 'phase-sample', amount: 'amount-sample', rate: 'rate-sample', timeLeft: 'timeLeft-sample' },
    'label-sample: phase-sample, amount-sample, rate-sample per second, timeLeft-sample',
    'label-sample: phase-sample, amount-sample, rate-sample por segundo, timeLeft-sample',
  ],
  [
    OutputTextKey.ProgressAmount,
    { done: 'done-sample', total: 'total-sample', unit: 'unit-sample' },
    'done-sample of total-sample unit-sample',
    'done-sample de total-sample unit-sample',
  ],
  [OutputTextKey.ProgressAmountOpen, { done: 'done-sample', unit: 'unit-sample' }, 'done-sample unit-sample', 'done-sample unit-sample'],
  [OutputTextKey.ProgressTimeLeft, { clock: 'clock-sample' }, 'ETA clock-sample', 'tempo restante clock-sample'],
  [
    OutputTextKey.ProgressPhaseRateLimited,
    { seconds: 'seconds-sample' },
    'rate limited, waiting seconds-samples',
    'limite de requisições, aguardando seconds-samples',
  ],
];

describe('the output text catalogue completeness', () => {
  it('has an English and a Portuguese entry for every key', () => {
    const emptyKeys = Object.values(OutputTextKey).filter(
      (key) => outputTextOf({ key, locale: ENGLISH_LOCALE }).text.length === 0 || outputTextOf({ key, locale: 'pt-BR' }).text.length === 0,
    );
    expect(emptyKeys).toEqual([]);
  });

  it.each(TEMPLATE_CASES)('fills %s in English and in Portuguese', (key, values, english, portuguese) => {
    expect(outputTemplateOf({ key, locale: ENGLISH_LOCALE, values }).text).toBe(english);
    expect(outputTemplateOf({ key, locale: 'pt-BR', values }).text).toBe(portuguese);
  });
});
