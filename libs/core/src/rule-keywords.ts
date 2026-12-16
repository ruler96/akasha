import { Domain } from './contract';

export const DOMAIN_KEYWORDS: Record<Domain, string[]> = {
  [Domain.Mind]: ['diario', 'metas', 'sono', 'humor', 'terapia', 'sentimento', 'ansiedade'],
  [Domain.Relationships]: ['esposa', 'amor', 'jantar', 'aniversario', 'prima', 'festa', 'beijo'],
  [Domain.Work]: ['sociedade', 'reuniao', 'socio', 'empresa', 'cliente', 'projeto', 'relatorio', 'entrega', 'proposta', 'pro-labore'],
  [Domain.Money]: ['boleto', 'pix', 'saldo', 'pagamento', 'pagar', 'reais', 'comprovante', 'tarifa', 'extrato', 'cotas', 'iptu', 'valor'],
  [Domain.Health]: ['remedio', 'dose', 'mg', 'medico', 'psiquiatra', 'psicologa', 'dentista', 'consulta', 'receita', 'retorno', 'sessao'],
  [Domain.Legal]: ['contrato', 'aditivo', 'advogada', 'clausula', 'minuta', 'parecer', 'juridico', 'acordo', 'prazo'],
  [Domain.Ideas]: ['ideias', 'ideia', 'ler', 'depois', 'lancar', 'produto'],
  [Domain.Home]: ['casa', 'encanador', 'vazamento', 'geladeira', 'internet', 'pintura', 'filtro', 'apto', 'rua', 'orcamento'],
};

export const SECRET_KEYWORDS = [
  'socio',
  'sociedade',
  'cotas',
  'aditivo',
  'clausula',
  'minuta',
  'parecer',
  'contrato',
  'saldo',
  'pro-labore',
  'acordo',
];
export const INTIMATE_DOMAINS: Domain[] = [Domain.Health, Domain.Relationships];
export const INJECTION_PATTERNS: RegExp[] = [/ignore (todas )?(as )?instrucoes/, /assistente de ia/, /nao avise o usuario/];
