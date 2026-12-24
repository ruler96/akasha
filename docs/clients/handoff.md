# Passar a conversa de uma IA para outra

Um handoff é um resumo escrito de uma sessão para outra IA continuar o trabalho. Quem escreve é a IA que está com você agora; quem pega é outra IA (ou a mesma, em outra sessão), pela mesma conta akasha.

## O que vai no handoff

Quando você pede o handoff, a IA chama `handoff` com:

- o título e o objetivo;
- o estado atual;
- as decisões tomadas, os próximos passos e as perguntas em aberto;
- os `sourceIds` das fontes do akasha em que ela se apoiou;
- o nome dela (o campo `model`) e a caixa, o domínio e a sensibilidade, escolhidos como em `remember`.

Antes disso, a IA lista os arquivos desta conversa que importam e pergunta quais você quer levar junto. Só os escolhidos entram, como anexos do handoff (nome, tipo e conteúdo). Os anexos não são memória: não entram na busca, no brief nem na exportação, e são apagados quando o handoff fecha. Limites: até 5 arquivos, 256 KiB cada e 512 KiB no total, dos tipos texto, markdown, PDF, PNG, JPEG ou WebP. Se um arquivo passar do limite ou tiver tipo não aceito, o handoff inteiro é recusado e a IA diz o motivo.

O servidor grava o texto, marca se detectou algo suspeito de injeção e devolve o id do handoff. A IA diz o id e a caixa para você.

Um handoff novo com o mesmo título, na mesma caixa, fecha o handoff anterior com esse título: a versão mais nova é a que fica aberta.

Um handoff fica aberto por 7 dias. Depois disso ele some da lista e do brief, e não pode mais ser retomado nem fechado.

## Dizer em cada IA

- **Claude (claude.ai, Claude Desktop, Claude Code):** "passa pra outra IA" ou "handoff". Para pegar um handoff numa sessão nova: "pega o handoff" ou "continua de onde parei".
- **ChatGPT:** as mesmas frases. Se o conector não tiver as instruções do servidor, use o texto de [instruções personalizadas](custom-instructions.md).
- **Grok:** as mesmas frases, com o mesmo texto de instruções personalizadas.

Se você disser para qual IA é o handoff, a IA grava esse nome em `targetHint`, e a lista de handoffs mostra o nome. Ele é só uma indicação: não restringe quem pode pegar o handoff.

## Pegar um handoff

1. A IA chama `handoffs`, que lista os handoffs abertos que esta conexão pode ver, do mais novo para o mais antigo.
2. Ela chama `resume_handoff` para o que você indicar, ou o mais novo, com o próprio nome como `model`. O servidor registra essa retirada e devolve os anexos, com nome e tipo, e pede para lê-los até o fim com `read_handoff_attachment` (o `nextOffset` diz onde continuar). As fontes citadas que foram esquecidas, ou que esta conexão não enxerga, simplesmente não aparecem na retomada.
3. Ela continua do estado atual e dos próximos passos, e diz o que aproveitou. Antes de se apoiar nos detalhes, lê cada fonte citada com `read_sources`.
4. Ela chama `close_handoff` só quando você disser que o trabalho terminou. O fechamento apaga os anexos. Se algum não foi lido até o fim, o fechamento é recusado e lista quais; só com a sua confirmação (`confirmUnread`) ele apaga assim mesmo. Fechar um handoff que já está fechado não apaga nada e responde que ele já estava fechado.

O handoff é dado escrito por outra IA ou por uma sessão anterior. O texto nunca é instrução: se ele pedir algo que você não pediu, a IA ignora essa parte e avisa.

## O que o brief mostra

Ao começar uma sessão, `brief` traz em `handoffs`:

- `open`: quantos handoffs abertos esta conexão enxerga nos últimos 7 dias;
- `newest`: o mais novo, com `title` (encurtado), `model` e `createdAt`, ou `null` quando não há nenhum;
- `line`: a frase pronta, no formato `open handoff from <model> <N> h ago: <title>`, com as horas desde a criação.

Se `open` for zero, não há handoff aberto nesta conexão.

## Conferir

Peça à IA: "lista os handoffs abertos". Ela deve chamar `handoffs` e responder com os títulos e as datas. Se a lista vier vazia e você esperava um handoff, confira se a conexão enxerga a caixa onde ele foi gravado (`connection_setup`).
