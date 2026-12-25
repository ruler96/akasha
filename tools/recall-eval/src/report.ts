import { RECALL_CUTOFFS, PERCENT_MULTIPLIER, LINE_SEPARATOR, RestrictionGroup } from './constants';
import type { EvalReport, StrategyReport } from './types/search-eval.types';
import type { Metrics } from './types/metrics.types';

const PERCENT_DIGITS = 1;
const TABLE_HEADER = `| recorte | perguntas | ${RECALL_CUTOFFS.map((cutoff) => `recall@${cutoff}`).join(' | ')} | MRR |`;
const TABLE_RULE = `|${' --- |'.repeat(RECALL_CUTOFFS.length + 3)}`;

function percentOf({ value }: { value: number }): string {
  return `${(value * PERCENT_MULTIPLIER).toFixed(PERCENT_DIGITS)}%`;
}

function rowOf({ label, metrics }: { label: string; metrics: Metrics }): string {
  const recalls = metrics.recalls.map(({ recall }) => percentOf({ value: recall }));
  return `| ${label} | ${metrics.questions} | ${recalls.join(' | ')} | ${metrics.meanReciprocalRank.toFixed(3)} |`;
}

function strategyLines({ strategy }: { strategy: StrategyReport }): string[] {
  const categories = Object.entries(strategy.byCategory).map(([label, metrics]) => rowOf({ label, metrics }));
  return [
    `### Estratégia ${strategy.name} (aplicável em ${strategy.applicable} perguntas)`,
    '',
    TABLE_HEADER,
    TABLE_RULE,
    rowOf({ label: 'todas', metrics: strategy.overall }),
    rowOf({ label: RestrictionGroup.Restricted, metrics: strategy.byRestriction[RestrictionGroup.Restricted] }),
    rowOf({ label: RestrictionGroup.Unrestricted, metrics: strategy.byRestriction[RestrictionGroup.Unrestricted] }),
    ...categories,
    '',
  ];
}

export function markdownOf({ report }: { report: EvalReport }): string {
  const { index } = report;
  const inText = index.inTextMatched + index.inTextMissed + index.inTextCapped;
  return [
    '# Avaliação de recall do akasha',
    '',
    `Perguntas avaliadas: ${report.evaluated}. Sem fonte de ouro: ${report.withoutGold}. Somente contagens e ids.`,
    '',
    '## Recall por estratégia',
    '',
    ...report.strategies.flatMap((strategy) => strategyLines({ strategy })),
    '## Checagem do índice',
    '',
    `- Perguntas checadas: ${index.questions}; termos de conteúdo: ${index.terms}; pares termo x fonte de ouro: ${index.termSourcePairs}.`,
    `- Termo presente no texto de ouro e a busca por ele devolveu a fonte: ${index.inTextMatched} de ${inText}.`,
    `- Termo presente no texto e a busca NÃO devolveu a fonte (falha de índice): ${index.inTextMissed}.`,
    `- Termo presente no texto, busca saturada no limite sem a fonte (indeterminado): ${index.inTextCapped}.`,
    `- Termo ausente do texto (falha de consulta): ${index.absentFromText}, dos quais a busca devolveu a fonte mesmo assim: ${index.absentMatched}.`,
    `- Termo ausente como palavra inteira mas com variação flexionada no texto de ouro (índice sem radical): ${index.absentInflected}.`,
    `- Perguntas com pelo menos um termo presente que o índice perdeu: ${index.questionsWithMissedTerms} de ${index.questions}.`,
    '',
  ].join(LINE_SEPARATOR);
}
