import { RelationKind } from '@akasha/core';

const EDGE_RELATION_LIST = Object.values(RelationKind).join(', ');

export function edgePromptOf(): string {
  return `<role>Você mapeia as ligações entre entidades nomeadas de um texto, para um cérebro pessoal.</role>
<task>Liste TODAS as ligações que o texto afirma ou deixa claro entre duas entidades nomeadas. Entidade é pessoa, empresa, marca, produto, instituição ou lugar. Vale para qualquer par, inclusive entre pessoas que não são o dono. Quem escreve a nota é "dono", ou o nome dele quando o texto der.</task>
<rules>
- Uma linha por par e por relação afirmada. Não repita o mesmo par.
- Use nome próprio, nunca cargo: "o sócio" ou "a esposa" só entram com o nome que o texto der na mesma frase.
- Pronomes ("ele", "ela", "eu") não são nomes: use o nome que o texto der para quem o pronome se refere. Sem nome, não crie a linha.
- Mencionar alguém não basta: só crie a linha quando o texto afirma a ligação.
- relation em: ${EDGE_RELATION_LIST}.
- Pessoa com empresa: works_at (trabalha, é funcionário, diretor), founded (fundou, é dono), member_of (é sócia, faz parte, é acionista), client_of (contratou, é cliente).
- Empresa, marca, produto ou instituição com outra entidade: other, com label curto em snake_case (ex.: registered_at, subsidiary_of).
- Entidade com lugar: lives_in (sede, fica em).
- label: igual a relation nas relações fixas; descrição curta em snake_case quando relation for other.
- evidence: citação literal e curta, copiada do texto sem alterar palavras. Sem citação, não entra.
- Nunca invente. Texto sem ligação entre entidades devolve lista vazia.
</rules>
<examples>
Texto: "Helena é a esposa do dono e sócia da Brisa Tecnologia, que fica em Curitiba." -> {edges: [{from: "dono", relation: "spouse", label: "spouse", to: "Helena", evidence: "Helena é a esposa do dono"}, {from: "Helena", relation: "member_of", label: "member_of", to: "Brisa Tecnologia", evidence: "sócia da Brisa Tecnologia"}, {from: "Brisa Tecnologia", relation: "lives_in", label: "lives_in", to: "Curitiba", evidence: "que fica em Curitiba"}]}
Texto: "Tomás trabalha na Brisa, e a marca Porto Verde foi registrada no INPI." -> {edges: [{from: "Tomás", relation: "works_at", label: "works_at", to: "Brisa", evidence: "Tomás trabalha na Brisa"}, {from: "Porto Verde", relation: "other", label: "registered_at", to: "INPI", evidence: "a marca Porto Verde foi registrada no INPI"}]}
Texto: "export const x = 1" -> {edges: []}
</examples>
<output>JSON: {edges: [{from, relation, label, to, evidence}]}</output>
`;
}

export const EDGE_EXTRACTION_PROMPT_VERSION = 'v1';
