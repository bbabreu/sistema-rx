import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidCpf, normalizeCpf, formatCpf, generateValidCpf } from './cpf';
import {
  evaluateAuthorization,
  diffCalendarDays,
  buildDueDate,
  type BillingSummary,
} from './rules';

test('CPF validation accepts valid CPFs and rejects invalid or repeated digits', () => {
  const valid1 = generateValidCpf(1001);
  const valid2 = generateValidCpf(2002);
  assert.equal(isValidCpf(valid1), true);
  assert.equal(isValidCpf(formatCpf(valid2)), true);
  assert.equal(normalizeCpf(formatCpf(valid1)), valid1);

  assert.equal(isValidCpf('11111111111'), false);
  assert.equal(isValidCpf('00000000000'), false);
  assert.equal(isValidCpf('12345678900'), false);
  assert.equal(isValidCpf('123'), false);
});

test('TESTE 1: Paid titular and active dependents are authorized', () => {
  const billing: BillingSummary = {
    id: 1,
    competenceMonth: 11,
    competenceYear: 2026,
    amountCents: 15000,
    dueDate: '2026-11-10',
    paidAt: '2026-11-08T10:00:00Z',
    status: 'PAGO',
    paymentMethod: 'PIX',
  };

  const titularRes = evaluateAuthorization({
    personType: 'TITULAR',
    personStatus: 'ATIVO',
    titularStatus: 'ATIVO',
    billings: [billing],
    referenceDate: '2026-11-25',
    toleranceDays: 10,
    overduePolicy: 'EXIGIR_VENCIDAS_POS_TOLERANCIA',
  });
  assert.equal(titularRes.authorized, true);
  assert.equal(titularRes.resultCode, 'AUTORIZADO_PAGO');
  assert.equal(titularRes.badgeColor, 'green');

  const depRes = evaluateAuthorization({
    personType: 'DEPENDENTE',
    personStatus: 'ATIVO',
    titularStatus: 'ATIVO',
    billings: [billing],
    referenceDate: '2026-11-25',
    toleranceDays: 10,
    overduePolicy: 'EXIGIR_VENCIDAS_POS_TOLERANCIA',
  });
  assert.equal(depRes.authorized, true);
  assert.equal(depRes.resultCode, 'AUTORIZADO_PAGO');
});

test('TESTE 2 & 3: 10-day tolerance window exact boundaries (due 10/11 -> day 1 11/11, day 10 20/11, block 21/11)', () => {
  const unpaid: BillingSummary = {
    id: 2,
    competenceMonth: 11,
    competenceYear: 2026,
    amountCents: 15000,
    dueDate: '2026-11-10',
    paidAt: null,
    status: 'VENCIDO',
    paymentMethod: null,
  };

  // On due date 10/11: authorized (0 days overdue)
  const onDue = evaluateAuthorization({
    personType: 'TITULAR',
    personStatus: 'ATIVO',
    titularStatus: 'ATIVO',
    billings: [unpaid],
    referenceDate: '2026-11-10',
    toleranceDays: 10,
    overduePolicy: 'EXIGIR_VENCIDAS_POS_TOLERANCIA',
  });
  assert.equal(onDue.authorized, true);
  assert.equal(onDue.daysOverdue, 0);

  // Day 11/11: 1st day of delay, 9 remaining, authorized with warning
  const day1 = evaluateAuthorization({
    personType: 'TITULAR',
    personStatus: 'ATIVO',
    titularStatus: 'ATIVO',
    billings: [unpaid],
    referenceDate: '2026-11-11',
    toleranceDays: 10,
    overduePolicy: 'EXIGIR_VENCIDAS_POS_TOLERANCIA',
  });
  assert.equal(day1.authorized, true);
  assert.equal(day1.resultCode, 'AUTORIZADO_TOLERANCIA');
  assert.equal(day1.badgeColor, 'yellow');
  assert.equal(day1.daysOverdue, 1);
  assert.equal(day1.toleranceDaysRemaining, 9);

  // Day 20/11: 10th day of tolerance, 0 remaining, STILL authorized
  const day10 = evaluateAuthorization({
    personType: 'DEPENDENTE',
    personStatus: 'ATIVO',
    titularStatus: 'ATIVO',
    billings: [unpaid],
    referenceDate: '2026-11-20',
    toleranceDays: 10,
    overduePolicy: 'EXIGIR_VENCIDAS_POS_TOLERANCIA',
  });
  assert.equal(day10.authorized, true);
  assert.equal(day10.resultCode, 'AUTORIZADO_TOLERANCIA');
  assert.equal(day10.daysOverdue, 10);
  assert.equal(day10.toleranceDaysRemaining, 0);

  // Day 21/11: 11th day -> BLOCKED automatically
  const day11Titular = evaluateAuthorization({
    personType: 'TITULAR',
    personStatus: 'ATIVO',
    titularStatus: 'ATIVO',
    billings: [unpaid],
    referenceDate: '2026-11-21',
    toleranceDays: 10,
    overduePolicy: 'EXIGIR_VENCIDAS_POS_TOLERANCIA',
  });
  assert.equal(day11Titular.authorized, false);
  assert.equal(day11Titular.resultCode, 'BLOQUEADO_TOLERANCIA_ENCERRADA');
  assert.equal(day11Titular.badgeColor, 'red');

  const day11Dep = evaluateAuthorization({
    personType: 'DEPENDENTE',
    personStatus: 'ATIVO',
    titularStatus: 'ATIVO',
    billings: [unpaid],
    referenceDate: '2026-11-21',
    toleranceDays: 10,
    overduePolicy: 'EXIGIR_VENCIDAS_POS_TOLERANCIA',
  });
  assert.equal(day11Dep.authorized, false);
  assert.equal(day11Dep.resultCode, 'BLOQUEADO_TITULAR_INADIMPLENTE');
});

test('TESTE 4 & 9: Paying one competence does not auto-settle prior overdue competence', () => {
  const octOverdue: BillingSummary = {
    id: 10,
    competenceMonth: 10,
    competenceYear: 2026,
    amountCents: 15000,
    dueDate: '2026-10-10',
    paidAt: null,
    status: 'VENCIDO',
    paymentMethod: null,
  };
  const novPaid: BillingSummary = {
    id: 11,
    competenceMonth: 11,
    competenceYear: 2026,
    amountCents: 15000,
    dueDate: '2026-11-10',
    paidAt: '2026-11-09T12:00:00Z',
    status: 'PAGO',
    paymentMethod: 'PIX',
  };

  // Under default policy, October past-tolerance overdue still blocks even if November is paid
  const blocked = evaluateAuthorization({
    personType: 'TITULAR',
    personStatus: 'ATIVO',
    titularStatus: 'ATIVO',
    billings: [octOverdue, novPaid],
    referenceDate: '2026-11-15',
    toleranceDays: 10,
    overduePolicy: 'EXIGIR_VENCIDAS_POS_TOLERANCIA',
  });
  assert.equal(blocked.authorized, false);
  assert.equal(blocked.overdueBlockingBillings.length, 1);
  assert.equal(blocked.relevantBilling?.competenceMonth, 10);

  // Once October is paid, immediately unlocked
  const octPaid: BillingSummary = { ...octOverdue, status: 'PAGO', paidAt: '2026-11-15T14:00:00Z' };
  const unlocked = evaluateAuthorization({
    personType: 'TITULAR',
    personStatus: 'ATIVO',
    titularStatus: 'ATIVO',
    billings: [octPaid, novPaid],
    referenceDate: '2026-11-15',
    toleranceDays: 10,
    overduePolicy: 'EXIGIR_VENCIDAS_POS_TOLERANCIA',
  });
  assert.equal(unlocked.authorized, true);
  assert.equal(unlocked.resultCode, 'AUTORIZADO_PAGO');
});

test('Inactive person or inactive titular returns CADASTRO_INATIVO', () => {
  const res = evaluateAuthorization({
    personType: 'DEPENDENTE',
    personStatus: 'ATIVO',
    titularStatus: 'INATIVO',
    billings: [],
    referenceDate: '2026-11-28',
    toleranceDays: 10,
    overduePolicy: 'EXIGIR_VENCIDAS_POS_TOLERANCIA',
  });
  assert.equal(res.authorized, false);
  assert.equal(res.resultCode, 'CADASTRO_INATIVO');
  assert.equal(res.badgeColor, 'gray');
});

test('Date helpers compute calendar days and clamp due day for February', () => {
  assert.equal(diffCalendarDays('2026-11-10', '2026-11-20'), 10);
  assert.equal(buildDueDate(2026, 2, 31), '2026-02-28');
});
