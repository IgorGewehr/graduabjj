'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { BillingPaymentMode } = require('../billing_payment_resolver');
const {
  buildBillingTemplatePayload,
  isUpcomingMonthlyStage,
  templateNameFor,
} = require('../billing_whatsapp_templates');
const {
  brDayIndex,
  normalizeAfterIssueOffsets,
  resolveAfterIssueStage,
  creationWhatsAppStage,
} = require('../billing_after_issue');

// ---- Template mapping ------------------------------------------------------

test('issued-N (mensalidade) usa cobranca_avencer nos 3 modos de pagamento', () => {
  for (const stage of ['issued-0', 'issued-3', 'issued-5', 'issued-7']) {
    assert.equal(isUpcomingMonthlyStage(stage), true);
    assert.equal(
      templateNameFor(stage, BillingPaymentMode.MERCADO_PAGO),
      'cobranca_avencer'
    );
    assert.equal(
      templateNameFor(stage, BillingPaymentMode.MANUAL_PIX),
      'cobranca_avencer_pix_manual'
    );
    assert.equal(
      templateNameFor(stage, BillingPaymentMode.NONE),
      'cobranca_avencer_sempix'
    );
  }
});

test('issued-N (avulsa) usa cobranca_avulsa_aberta', () => {
  assert.equal(
    templateNameFor('issued-3', BillingPaymentMode.NONE, 'avulsa'),
    'cobranca_avulsa_aberta_sempix'
  );
});

test('issued-N preenche {{5}} com os dias até o vencimento', () => {
  const payload = buildBillingTemplatePayload({
    stage: 'issued-5',
    studentName: 'Ana',
    academyName: 'Academia Centro',
    amountFormatted: 'R$ 150,00',
    dueDateFormatted: '10/08/2026',
    daysUntilDue: 5,
  });
  assert.equal(payload.templateName, 'cobranca_avencer_sempix');
  assert.deepEqual(payload.variables, [
    'Ana', 'Academia Centro', 'R$ 150,00', '10/08/2026', '5',
  ]);
});

// ---- Calendário BR ---------------------------------------------------------

test('brDayIndex usa o dia de parede de Brasília (UTC-3)', () => {
  // 02:00Z de 05/ago = 23:00 de 04/ago em Brasília.
  const lateNight = brDayIndex(new Date('2026-08-05T02:00:00Z'));
  const morning = brDayIndex(new Date('2026-08-04T12:00:00Z'));
  assert.equal(lateNight, morning);
  assert.equal(
    brDayIndex(new Date('2026-08-05T03:00:00Z')) - morning,
    1
  );
});

// ---- Offsets ---------------------------------------------------------------

test('normalizeAfterIssueOffsets: ausente => [], só inteiros positivos, ordenado', () => {
  assert.deepEqual(normalizeAfterIssueOffsets(undefined), []);
  assert.deepEqual(normalizeAfterIssueOffsets('x'), []);
  assert.deepEqual(normalizeAfterIssueOffsets([7, 3, 5, 3, 0, -1, 'a']), [3, 5, 7]);
});

// ---- Decisão do cron -------------------------------------------------------

test('resolveAfterIssueStage dispara só no dia configurado e com vencimento no futuro', () => {
  const base = { offsets: [3, 5, 7], dueSoonFiresToday: false };
  assert.equal(
    resolveAfterIssueStage({ ...base, daysSinceIssue: 3, daysUntilDue: 7 }),
    'issued-3'
  );
  assert.equal(
    resolveAfterIssueStage({ ...base, daysSinceIssue: 4, daysUntilDue: 6 }),
    null
  );
  // Vence hoje ou já venceu: a régua de vencimento/atraso assume.
  assert.equal(
    resolveAfterIssueStage({ ...base, daysSinceIssue: 7, daysUntilDue: 0 }),
    null
  );
  assert.equal(
    resolveAfterIssueStage({ ...base, daysSinceIssue: 7, daysUntilDue: -2 }),
    null
  );
});

test('resolveAfterIssueStage não duplica mensagem no mesmo dia do aviso a-vencer', () => {
  assert.equal(
    resolveAfterIssueStage({
      offsets: [3, 5, 7],
      daysSinceIssue: 5,
      daysUntilDue: 3,
      dueSoonFiresToday: true,
    }),
    null
  );
});

test('resolveAfterIssueStage tolera dados ausentes', () => {
  assert.equal(
    resolveAfterIssueStage({ offsets: [3], daysSinceIssue: null, daysUntilDue: 5 }),
    null
  );
  assert.equal(
    resolveAfterIssueStage({ offsets: [], daysSinceIssue: 3, daysUntilDue: 5 }),
    null
  );
});

// ---- Aviso no dia da emissão (onFinancialCreated) --------------------------

test('creationWhatsAppStage: mensalidade usa issued-0 (tem template), avulsa mantém CREATED', () => {
  assert.equal(creationWhatsAppStage('monthly_tuition', 10), 'issued-0');
  assert.equal(creationWhatsAppStage(undefined, 10), 'issued-0');
  assert.equal(creationWhatsAppStage('avulsa', 10), 'CREATED');
  // Mensalidade criada já vencendo hoje/vencida: não manda "faltam 0 dias".
  assert.equal(creationWhatsAppStage('monthly_tuition', 0), null);
  assert.equal(creationWhatsAppStage('monthly_tuition', -3), null);
});
