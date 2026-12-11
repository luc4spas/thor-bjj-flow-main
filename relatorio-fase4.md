# Thor BJJ Flow — Relatório da Fase 4 (revisada)

Data: 11/12/2026. Pacote cumulativo: monitor v12 + Fases 1, 2, 3 + cobrança
recorrente v2 + Fase 4. **A régua de cobrança e a InfinitePay foram adiadas
de novo e NÃO estão neste pacote.**

## O que entrou

### 1. Portal do aluno (`/portal`, público, mobile-first)
- Login por matrícula + telefone ou CPF. Frequência do mês (grade de dias
  treinados a partir dos checkins), próxima mensalidade (valor, vencimento,
  selo Em dia/Em atraso), Pix copia-e-cola com a chave de
  `configuracoes_academia`, faixa com `FaixaBelt` e tempo de treino.
- Responsável de kid usa o mesmo acesso do aluno.
- Acesso sem senha e sem enfraquecer o RLS: tudo passa por funções
  `SECURITY DEFINER` (`portal_verificar`, `portal_dados`, `portal_encerrar`);
  sessão efêmera de 12h em `portal_sessoes` (token UUID em hash SHA-256, só
  no React state — nunca em `localStorage` nem na URL).
- **Limitação:** sem contagem/bloqueio de tentativas no banco — se houver
  abuso, vale rate limit via Edge Function antes de divulgar o link.

### 2. Cadastro por link com termo digital (`/cadastro`, público)
- Aluno/responsável preenche os dados e assina o termo (checkbox + nome
  digitado, com data/hora). Responsável obrigatório se menor de 18.
- Tabelas `cadastros_pendentes` e `termo_assinaturas`; o texto do termo fica
  em `src/lib/portal.ts` (`TERMO_VERSAO = "2026-12-11 v1"`) e é enviado como
  snapshot — o documento assinado nunca muda depois.
- Termo em HTML imprimível (botão Imprimir; "Salvar como PDF" no navegador),
  sem dependência pesada. **A academia deve revisar o texto com um advogado**
  (aviso visível na tela e na impressão).
- Lista interna `/app/cadastros` (owner/admin): aprovar (abre o cadastro do
  aluno com prefill e vincula o termo) ou recusar com motivo. Aba "Termo" na
  ficha do aluno.
- **Limitação:** o prefill da aprovação cobre nome, nascimento, telefone e
  e-mail; CPF, faixa e responsável devem ser conferidos manualmente.

### 3. Graduação por mérito + tela de critérios
- Tabela `criterios_graduacao` (por faixa: frequência mínima e tempo mínimo),
  com seed inicial (Branca–Verde 48 treinos/6 meses; Azul/Roxa 96/12; Marrom
  120/12; Preta 0/0). **Os professores precisam confirmar os valores oficiais.**
- Tela `/app/graduacao` (owner/admin), 3 abas: Aptos (frequência acumulada +
  tempo de faixa vs. critérios), Critérios (edição salva no banco) e Histórico.
  Graduação em lote, registro em `historico_graduacoes`, certificado
  imprimível (HTML, preto/vermelho/branco).
- **Limitação:** não existia data de início da faixa no banco. A migration
  cria `alunos.data_inicio_faixa` (nula para alunos antigos); a estimativa usa,
  nesta ordem: última graduação registrada → `data_inicio_faixa` → início do
  contrato ativo → `created_at`. Os dois últimos casos são aproximados e a tela
  marca "(aprox.)". A partir da primeira graduação feita pelo sistema o tempo
  passa a ser exato.

### 4. Turmas e grade de horários
- Tabela `turmas` (nome, professor, dias, horários, capacidade opcional,
  ativa) e `alunos.turma_id` (FK opcional; excluir turma só desvincula).
- Tela `/app/turmas` (owner/admin): CRUD, detalhe com alunos vinculados
  (vínculo gerenciado só aqui), lotação e participação em 30 dias.
- **Limitação:** os checkins não carregam turma — participação e lotação são
  calculadas pelos alunos vinculados. Aluno que treina em duas turmas só conta
  na turma do seu vínculo.

### 5. Loja da academia
- Tabelas `produtos`, `produto_tamanhos` (estoque) e `vendas_loja`.
- Tela `/app/loja` (owner/admin): catálogo, venda simples (1 produto, 1
  tamanho, 1 quantidade por venda), ajuste manual de estoque, ativar/desativar
  produto (sem excluir — as vendas o referenciam), últimas 100 vendas.
- A venda cai no financeiro como receita (`categoria='Loja'`, `status='pago'`)
  pela função `registrar_venda_loja` (transação única no banco: confere
  estoque, grava venda + lançamento e baixa o estoque; sem estoque, recusa).
- Vitrine no portal do aluno (só preços e tamanhos em estoque; compra na
  recepção, sem compra pelo portal).
- **Limitações:** sem carrinho multi-item (2 itens = 2 vendas); sem
  devolução/estorno automático; sem tabela de movimentações de estoque
  (ajuste manual não registra quem/quando); o filtro por categoria do
  Financeiro não lista "Loja" (os valores entram nos totais normalmente).

### 6. Responsividade total + menu mobile estilo aplicativo
- Revisão de todas as telas em 360–768px; corrigidos: tabelas sem rolagem
  (Cadastros, Turmas, Relatórios, ficha do aluno), abas da ficha em 360px,
  `TabsList` do Financeiro, diálogos com altura máxima (rede de segurança em
  `styles.css`).
- Menu mobile: barra inferior fixa com Início, Alunos, Financeiro, Catraca e
  Mais; "Mais" abre um sheet com busca global e todas as seções (incluindo
  Turmas, Graduação, Cadastros e Loja); alvos de toque ~56px; `safe-area` no
  iPhone. Menu lateral de desktop intacto.

## Migrations a rodar (nesta ordem, no SQL Editor do Supabase)

1. `supabase/migrations/20261211170000_fase4_turmas_graduacao.sql`
2. `supabase/migrations/20261211170100_fase4_portal_cadastro.sql`
3. `supabase/migrations/20261211170200_fase4_loja.sql`

Não rodar de novo: `20261211150000` (cobrança recorrente — já aplicada) e
`20261211160000` (Fase 3 — já aplicada), nem as antigas de 2026-05 a 2026-11.
Depois das migrations: regenerar `src/integrations/supabase/types.ts` com o
Supabase CLI (os arquivos usam os wrappers locais `dbFase4`/`dbLoja` até lá).

## Passo a passo para aplicar

1. **Banco primeiro:** SQL Editor → colar as 3 migrations acima, nesta ordem → Run.
2. Extrair `thor-fase4-ui-ux-v1.zip` por cima de `D:\SISTEMAS\thor-bjj-flow-main\`
   (cumulativo; se já aplicou alguma versão via zip, use o zip, não o patch).
3. `npm run build` (o Vite regenera o `routeTree.gen.ts`) e deploy no Netlify.
4. Conferir: `/portal` sem login; `/cadastro` sem login; `/app/turmas`,
   `/app/graduacao`, `/app/cadastros` e `/app/loja` no menu; menu inferior no
   celular.
5. Preencher chave Pix e WhatsApp em Configurações → Dados da academia;
   confirmar os critérios de graduação com os professores; cadastrar as
   turmas oficiais e os produtos da loja.

## Verificação

- `npx esbuild` (transform) passou em todos os arquivos novos/alterados da
  Fase 4 (20 arquivos rechecados na montagem do pacote, incluindo
  `routeTree.gen.ts` e `app.tsx`).
- Não houve teste ao vivo nem `npm run build` (sem `node_modules` no clone);
  o deploy no Netlify valida o build completo. Migrations revisadas
  (parênteses balanceados após remover strings/comentários), não executadas
  contra o banco de produção.

## O que NÃO entrou (adiado)

- Régua de cobrança com Pix e integração InfinitePay — adiados de novo, fora
  desta fase. A cobrança gerada pela rotina recorrente é a base que a régua
  vai usar depois.
- Chamada por foto da turma — descartada (a catraca já cobre presença).
- Papéis Recepção e Financeiro — continuam pendentes (só owner/admin/
  instructor no auth/RLS).
