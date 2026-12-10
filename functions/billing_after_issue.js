'use strict';

// Régua de lembretes DEPOIS DA EMISSÃO (pedido do dono, dez/2026): avisar no
// dia em que a parcela é emitida e de novo N dias depois (ex.: 3, 5, 7),
// sempre dizendo quantos dias faltam para o vencimento. Complementa — não
// substitui — a régua "antes do vencimento" (dueSoonOffsets, contada a partir
// do vencimento) e a de atraso (D+1..D+30).
//
// Lógica pura aqui (testável sem Firestore); o cron scheduledDueSoonReminder
// e o trigger onFinancialCreated (server_functions.js) só fazem o I/O.
//
// Template: reaproveita o cobranca_avencer (aprovado na Meta, "Faltam {{5}}
// dia(s) para o vencimento") via stage 'issued-N' — ver
// isUpcomingMonthlyStage em billing_whatsapp_templates.js. Nenhum template
// novo precisa de aprovação.

const DAY_MS = 24 * 60 * 60 * 1000;
// Brasil sem horário de verão desde 2019 — UTC-3 fixo. O servidor de CF roda
// em UTC; sem esse ajuste, uma parcela emitida às 22h (BR) contaria como
// emitida "amanhã".
const BR_OFFSET_MS = 3 * 60 * 60 * 1000;

/** Índice do dia de calendário em Brasília (diferença entre dois = dias). */
function brDayIndex(date) {
  return Math.floor((date.getTime() - BR_OFFSET_MS) / DAY_MS);
}

/**
 * Sanitiza `settings/billingReminders.afterIssueOffsets`. Ausente => [] (opt-in:
 * academias que nunca mexeram não passam a receber mensagens novas — regra
 * "tudo é aditivo"). 0 é descartado: o aviso do dia da emissão é o toggle
 * notifyOnCreation (disparado na criação, não no cron).
 */
function normalizeAfterIssueOffsets(raw) {
  if (!Array.isArray(raw)) return [];
  return Array.from(new Set(
    raw.map((n) => Math.trunc(Number(n))).filter((n) => Number.isFinite(n) && n > 0)
  )).sort((a, b) => a - b);
}

/**
 * Decide se hoje sai um lembrete pós-emissão. Retorna o stage ('issued-N') ou
 * null. Regras:
 *  - só no dia exato configurado (não todo dia da janela);
 *  - só se o vencimento ainda está no FUTURO (vence hoje/vencido é papel da
 *    régua D+0/D+N — não mandar "faltam 0 dias");
 *  - se o aviso a-vencer (due-N) já sai hoje pra esta parcela, não manda um
 *    segundo WhatsApp no mesmo dia.
 */
function resolveAfterIssueStage({
  offsets,
  daysSinceIssue,
  daysUntilDue,
  dueSoonFiresToday = false,
}) {
  if (!Array.isArray(offsets) || offsets.length === 0) return null;
  if (!Number.isInteger(daysSinceIssue) || !Number.isInteger(daysUntilDue)) {
    return null;
  }
  if (daysUntilDue <= 0) return null;
  if (dueSoonFiresToday) return null;
  if (!offsets.includes(daysSinceIssue)) return null;
  return `issued-${daysSinceIssue}`;
}

/**
 * Stage do WhatsApp disparado na criação da parcela (notifyOnCreation).
 * Mensalidade NÃO tem template CREATED aprovado na Meta — antes disso, o
 * toggle "Avisar quando a parcela for criada" caía em template_unavailable e
 * nada saía para mensalidade. Agora usa 'issued-0' (cobranca_avencer, com os
 * dias até o vencimento). Avulsas mantêm CREATED (cobranca_avulsa_aberta).
 */
function creationWhatsAppStage(chargeType, daysUntilDue) {
  const type = chargeType || 'monthly_tuition';
  if (type !== 'monthly_tuition') return 'CREATED';
  if (!Number.isInteger(daysUntilDue) || daysUntilDue <= 0) return null;
  return 'issued-0';
}

module.exports = {
  brDayIndex,
  creationWhatsAppStage,
  normalizeAfterIssueOffsets,
  resolveAfterIssueStage,
};
