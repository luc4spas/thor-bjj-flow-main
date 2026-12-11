/**
 * Papéis (perfis) de acesso — Thor BJJ Flow (Fase 2 do plano UI/UX).
 *
 * Descrição única do que cada perfil pode ver e fazer, usada na tela de
 * Usuários e em Configurações. As permissões aqui descritas refletem as
 * rotas liberadas hoje no código (ProtectedRoute) e a regra de edição
 * de perfis (admin não edita owner; ninguém edita a si mesmo).
 *
 * Papéis que EXISTEM hoje: owner, admin, instructor.
 * Papéis PROPOSTOS no plano (Recepção, Financeiro) AINDA NÃO EXISTEM
 * como valores no banco nem nas regras de acesso — criá-los exige novo
 * valor de role, ajuste nas rotas e revisão do RLS. Está registrado
 * como decisão pendente no relatório da Fase 2; não inventar o papel
 * só na interface.
 */

import type { AppRole } from "@/lib/auth-context";

export interface PapelInfo {
  role: AppRole;
  label: string;
  descricao: string;
  pode: string[];
}

export const PAPEIS: PapelInfo[] = [
  {
    role: "owner",
    label: "Owner",
    descricao: "Dono da academia. Acesso total ao sistema, incluindo gestão de usuários e troca de perfil de qualquer pessoa.",
    pode: [
      "Todas as telas, incluindo Financeiro, Relatórios e Configurações",
      "Criar, editar e excluir alunos, contratos e lançamentos",
      "Criar e excluir usuários e alterar o perfil de qualquer pessoa",
    ],
  },
  {
    role: "admin",
    label: "Admin",
    descricao: "Gestão do dia a dia. Quase tudo que o Owner faz, exceto mexer em contas Owner.",
    pode: [
      "Todas as telas, incluindo Financeiro, Relatórios e Configurações",
      "Criar, editar e excluir alunos, contratos e lançamentos",
      "Criar usuários e alterar perfis — exceto o perfil de um Owner",
    ],
  },
  {
    role: "instructor",
    label: "Instrutor (Professor)",
    descricao: "Professor. Vê alunos, frequência e catraca para acompanhar os treinos; não vê dinheiro nem configurações.",
    pode: [
      "Alunos (ver e editar dados), Frequência e Catraca",
      "Registrar check-in manual e cadastrar facial",
    ],
  },
];

/** Papéis propostos no plano que ainda não existem no sistema. */
export const PAPEIS_PROPOSTOS: { label: string; descricao: string }[] = [
  {
    label: "Recepção",
    descricao: "Atendimento: alunos, frequência e financeiro só para consulta/baixa — sem Configurações nem gestão de usuários.",
  },
  {
    label: "Financeiro",
    descricao: "Financeiro, contratos e relatórios — sem alunos (edição) nem gestão de usuários.",
  },
];

export function papelInfo(role: AppRole): PapelInfo {
  return PAPEIS.find((p) => p.role === role) ?? PAPEIS[2];
}
