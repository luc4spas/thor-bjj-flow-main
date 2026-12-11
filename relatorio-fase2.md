# Relatório — Fase 2 (Operação diária) — Thor BJJ Flow

> Entrega de 11/12/2026. Nada aqui apagou, mesclou ou alterou dado real.
> Verificação feita: sintaxe com esbuild em todos os arquivos alterados
> (26/26 OK). Não houve teste ao vivo nem `npm run build` aqui (sem
> `node_modules` no clone) — o build do Netlify valida o resto.

## O que foi entregue

1. **Ficha do aluno** (`src/components/aluno-ficha-dialog.tsx`): abre ao
   clicar na linha do aluno ou pela busca global. Resumo (foto quando
   cadastrada depois do monitor v10, faixa/graus, último acesso,
   frequência 30/90 dias, média semanal, contrato ativo, situação
   financeira), Frequência (grade dos últimos 30 dias + últimos 15
   check-ins), Financeiro (parcelas, baixa direto da ficha, mensagem de
   cobrança para copiar) e Documentos (contratos como documentos).
   Ações: WhatsApp, Editar, Trocar plano, Cadastrar facial e Cancelar
   contrato — tudo com os mesmos números da lista, do Financeiro e da
   Frequência.
2. **Financeiro**: ordenação clicável (Vencimento, Aluno, Valor);
   períodos prontos (Todos, Este mês, Vencidos, Próximos 7 dias);
   exportação do período filtrado em Excel; baixa em lote com seleção
   por checkbox; exclusão com confirmação nomeando o lançamento.
   O botão "Pagar" já era único por linha (o menu "⋯" não tinha outra
   ação de pagamento) — mantido assim.
3. **Busca global** (`src/components/busca-global.tsx`): na barra
   superior do layout e no menu mobile. Busca por nome, telefone ou
   matrícula, atalho **Ctrl+K** ou **/**, setas + Enter, abre a ficha
   de qualquer tela.
4. **Design system**: `ui-states.tsx` (skeleton, vazio, selo) é agora o
   único padrão — removidas as variações paralelas em Configurações
   ("Nenhum plano encontrado.") e Usuários ("Nenhum usuário
   encontrado."). Todo botão só com ícone ganhou `title` + `aria-label`
   (listas, Financeiro, Frequência, Configurações, Usuários e
   paginação). Excluir check-in passou a pedir confirmação nomeando
   aluno e data. O selo flutuante "Powered by Netlify" não existe no
   código — a limpeza de selos injetados em `__root.tsx` foi estendida
   para removê-lo do DOM quando aparecer (ver item 5 abaixo).
5. **Frequência**: visão "Por aluno" (total no período, dias distintos,
   média semanal, último acesso; clique abre os check-ins do aluno) e
   exportação do período em Excel. Paleta oficial de faixas em
   `src/lib/faixas.ts`, usada em Dashboard, Relatórios, lista e ficha.
6. **Configurações e usuários**: duração do plano exibida como "1 mês",
   "2 meses" (não mais "1 m") com aviso quando o nome sugere outra
   duração (ex.: Bimestral cadastrado com 1 mês); seção "Usuários e
   Permissões" funcional (quadro de papéis + contagem de usuários +
   link para Usuários); tela de Usuários com o quadro de papéis e o
   que cada um pode ver e fazer.

## Limitações encontradas (não inventadas)

- **Não há turmas no banco.** Nenhum campo/tabela de turma existe no
  schema — por isso não há visão por turma na Frequência. Turmas e
  grade de horários são Fase 4 do plano.
- **Não há termo de responsabilidade digital.** A aba Documentos da
  ficha mostra os contratos; o termo assinado depende do cadastro por
  link (Fase 4).
- **Não há chave Pix da academia cadastrada.** A mensagem de cobrança
  copiada da ficha não inclui a chave Pix (não existe esse dado no
  sistema). Para o copia-e-cola funcionar, falta um campo de
  configuração com a chave Pix.
- **"Trancar acesso" não foi implementado.** Não existe campo de
  bloqueio no schema (nem status "suspenso" no contrato). Trancar
  precisaria de um novo campo/status — decisão pendente (abaixo).

## Decisões pendentes do Lucas

1. **Papéis Recepção e Financeiro**: só existem Owner, Admin e
   Instrutor (Professor) no sistema. Criar Recepção/Financeiro exige
   novo valor de perfil, ajuste nas rotas e revisão do RLS. Manter
   como está ou criar?
2. **"Trancar acesso"**: criar um campo de bloqueio (ex.:
   `alunos.bloqueado`) ou um status "suspenso" no contrato? Sem isso,
   a única forma de bloquear é cancelar o contrato.
3. **Chave Pix da academia**: qual chave usar nas mensagens de
   cobrança? E onde cadastrar (Configurações)?
4. **Selo "Powered by Netlify"**: se continuar aparecendo depois
   desta versão, ele vem das configurações do site no painel do
   Netlify (não do código) e precisa ser desligado lá.
5. **Durações de planos**: o aviso de "duração divergente do nome"
   em Configurações aponta os planos a corrigir — a lista oficial de
   planos (nome, valor, duração) continua pendente da Fase 1 (ver
   `lista-limpeza-fase1.md`).

## Não feito (fora do escopo da Fase 2)

Régua de cobrança, alerta de aluno sumindo, portal do aluno, aula
experimental, graduação por mérito, cadastro por link, turmas/grade,
loja, InfinitePay e chamada por foto da turma (descartada).
