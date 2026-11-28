export type PersonType = 'TITULAR' | 'DEPENDENTE';
export type PersonStatus = 'ATIVO' | 'INATIVO';
export type BillingStatus = 'PENDENTE' | 'EMITIDO' | 'PAGO' | 'VENCIDO' | 'CANCELADO';
export type OverduePolicy = 'EXIGIR_VENCIDAS_POS_TOLERANCIA' | 'SOMENTE_VIGENTE';

export type AuthorizationResultCode =
  | 'AUTORIZADO_PAGO'
  | 'AUTORIZADO_NO_PRAZO'
  | 'AUTORIZADO_TOLERANCIA'
  | 'BLOQUEADO_TOLERANCIA_ENCERRADA'
  | 'BLOQUEADO_TITULAR_INADIMPLENTE'
  | 'CADASTRO_INATIVO'
  | 'NAO_ENCONTRADO';

export interface BillingSummary {
  id: number;
  competenceMonth: number;
  competenceYear: number;
  amountCents: number;
  dueDate: string; // YYYY-MM-DD
  paidAt: string | null;
  status: BillingStatus;
  paymentMethod: string | null;
}

export interface AuthorizationEvaluationInput {
  personType: PersonType;
  personStatus: PersonStatus;
  titularStatus: PersonStatus;
  billings: BillingSummary[];
  referenceDate: string; // YYYY-MM-DD
  toleranceDays: number;
  overduePolicy: OverduePolicy;
  allowToleranceUsage?: boolean;
}

export interface AuthorizationEvaluationResult {
  authorized: boolean;
  resultCode: AuthorizationResultCode;
  badgeColor: 'green' | 'yellow' | 'red' | 'gray';
  headline: string;
  message: string;
  blockReason: string | null;
  daysOverdue: number;
  toleranceDaysRemaining: number | null;
  blockDate: string | null;
  relevantBilling: BillingSummary | null;
  overdueBlockingBillings: BillingSummary[];
}

export function diffCalendarDays(fromIsoDate: string, toIsoDate: string): number {
  const [fy, fm, fd] = fromIsoDate.slice(0, 10).split('-').map(Number);
  const [ty, tm, td] = toIsoDate.slice(0, 10).split('-').map(Number);
  const fromMs = Date.UTC(fy, fm - 1, fd);
  const toMs = Date.UTC(ty, tm - 1, td);
  return Math.round((toMs - fromMs) / 86_400_000);
}

export function addCalendarDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function getCompetenceFromDate(isoDate: string): { month: number; year: number } {
  const [y, m] = isoDate.slice(0, 10).split('-').map(Number);
  return { month: m, year: y };
}

export function buildDueDate(year: number, month: number, dueDay: number): string {
  const maxDayInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const clampedDay = Math.min(Math.max(1, dueDay), maxDayInMonth);
  return `${year}-${String(month).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function formatCompetence(month: number, year: number): string {
  return `${String(month).padStart(2, '0')}/${year}`;
}

export function formatCurrencyCents(cents: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format((cents || 0) / 100);
}

export function formatDateBr(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const clean = isoDate.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function evaluateAuthorization(
  input: AuthorizationEvaluationInput
): AuthorizationEvaluationResult {
  const {
    personType,
    personStatus,
    titularStatus,
    billings,
    referenceDate,
    toleranceDays,
    overduePolicy,
    allowToleranceUsage = true,
  } = input;

  const { month: curMonth, year: curYear } = getCompetenceFromDate(referenceDate);

  const sortedBillings = [...billings]
    .filter((b) => b.status !== 'CANCELADO')
    .sort((a, b) => {
      if (a.competenceYear !== b.competenceYear) return a.competenceYear - b.competenceYear;
      return a.competenceMonth - b.competenceMonth;
    });

  const currentBilling =
    sortedBillings.find(
      (b) => b.competenceYear === curYear && b.competenceMonth === curMonth
    ) ||
    sortedBillings[sortedBillings.length - 1] ||
    null;

  if (personStatus !== 'ATIVO' || titularStatus !== 'ATIVO') {
    return {
      authorized: false,
      resultCode: 'CADASTRO_INATIVO',
      badgeColor: 'gray',
      headline: 'CADASTRO INATIVO',
      message: 'Cadastro inativo. Procure a administração.',
      blockReason:
        titularStatus !== 'ATIVO'
          ? 'Cadastro do paciente titular encontra-se inativo.'
          : 'Cadastro do paciente encontra-se inativo.',
      daysOverdue: 0,
      toleranceDaysRemaining: null,
      blockDate: null,
      relevantBilling: currentBilling,
      overdueBlockingBillings: [],
    };
  }

  const unpaidBillings = sortedBillings.filter((b) => b.status !== 'PAGO');

  // Identify unpaid billings whose due date is in the past and exceeded tolerance
  const blockingBillings = unpaidBillings.filter((b) => {
    const overdue = diffCalendarDays(b.dueDate, referenceDate);
    if (!allowToleranceUsage && overdue > 0) return true;
    return overdue > toleranceDays;
  });

  if (overduePolicy === 'EXIGIR_VENCIDAS_POS_TOLERANCIA' && blockingBillings.length > 0) {
    const oldestBlocking = blockingBillings[0];
    const overdueDays = diffCalendarDays(oldestBlocking.dueDate, referenceDate);
    const blockDate = addCalendarDays(oldestBlocking.dueDate, toleranceDays + 1);
    const isDependent = personType === 'DEPENDENTE';

    return {
      authorized: false,
      resultCode: isDependent
        ? 'BLOQUEADO_TITULAR_INADIMPLENTE'
        : 'BLOQUEADO_TOLERANCIA_ENCERRADA',
      badgeColor: 'red',
      headline: isDependent
        ? 'ACESSO BLOQUEADO — Titular responsável possui mensalidade pendente.'
        : 'ACESSO BLOQUEADO',
      message: isDependent
        ? `ACESSO BLOQUEADO — Titular responsável possui mensalidade pendente (${formatCompetence(oldestBlocking.competenceMonth, oldestBlocking.competenceYear)}, ${overdueDays} dias em atraso).`
        : 'Prazo de tolerância encerrado. Regularize a mensalidade para liberar a utilização.',
      blockReason: `Mensalidade ${formatCompetence(oldestBlocking.competenceMonth, oldestBlocking.competenceYear)} vencida em ${formatDateBr(oldestBlocking.dueDate)} (${overdueDays} dias de atraso; tolerância de ${toleranceDays} dias encerrada).`,
      daysOverdue: overdueDays,
      toleranceDaysRemaining: 0,
      blockDate,
      relevantBilling: oldestBlocking,
      overdueBlockingBillings: blockingBillings,
    };
  }

  // If policy is SOMENTE_VIGENTE, check if currentBilling itself exceeded tolerance
  if (currentBilling && currentBilling.status !== 'PAGO') {
    const overdueDays = diffCalendarDays(currentBilling.dueDate, referenceDate);
    const blockDate = addCalendarDays(currentBilling.dueDate, toleranceDays + 1);

    if (overdueDays > toleranceDays || (!allowToleranceUsage && overdueDays > 0)) {
      const isDependent = personType === 'DEPENDENTE';
      return {
        authorized: false,
        resultCode: isDependent
          ? 'BLOQUEADO_TITULAR_INADIMPLENTE'
          : 'BLOQUEADO_TOLERANCIA_ENCERRADA',
        badgeColor: 'red',
        headline: isDependent
          ? 'ACESSO BLOQUEADO — Titular responsável possui mensalidade pendente.'
          : 'ACESSO BLOQUEADO',
        message: isDependent
          ? `ACESSO BLOQUEADO — Titular responsável possui mensalidade pendente (${formatCompetence(currentBilling.competenceMonth, currentBilling.competenceYear)}).`
          : 'Prazo de tolerância encerrado. Regularize a mensalidade para liberar a utilização.',
        blockReason: `Mensalidade ${formatCompetence(currentBilling.competenceMonth, currentBilling.competenceYear)} vencida em ${formatDateBr(currentBilling.dueDate)} (${overdueDays} dias de atraso).`,
        daysOverdue: overdueDays,
        toleranceDaysRemaining: 0,
        blockDate,
        relevantBilling: currentBilling,
        overdueBlockingBillings: [currentBilling],
      };
    }

    if (overdueDays > 0) {
      const remaining = Math.max(0, toleranceDays - overdueDays);
      return {
        authorized: true,
        resultCode: 'AUTORIZADO_TOLERANCIA',
        badgeColor: 'yellow',
        headline: 'ACESSO AUTORIZADO — ATENÇÃO',
        message: 'Mensalidade em atraso. Paciente ainda está dentro do prazo de tolerância.',
        blockReason: null,
        daysOverdue: overdueDays,
        toleranceDaysRemaining: remaining,
        blockDate,
        relevantBilling: currentBilling,
        overdueBlockingBillings: [],
      };
    }

    // Before or on due date (not paid yet, not overdue)
    return {
      authorized: true,
      resultCode: 'AUTORIZADO_NO_PRAZO',
      badgeColor: 'green',
      headline: 'ACESSO AUTORIZADO',
      message: `Mensalidade dentro do prazo de vencimento (${formatDateBr(currentBilling.dueDate)}). Paciente autorizado a utilizar o Raio-X.`,
      blockReason: null,
      daysOverdue: 0,
      toleranceDaysRemaining: toleranceDays,
      blockDate,
      relevantBilling: currentBilling,
      overdueBlockingBillings: [],
    };
  }

  // Also check if an older unpaid billing is currently in tolerance while currentBilling is paid
  const olderInTolerance = unpaidBillings.find((b) => {
    const overdue = diffCalendarDays(b.dueDate, referenceDate);
    return overdue > 0 && overdue <= toleranceDays;
  });

  if (olderInTolerance) {
    const overdueDays = diffCalendarDays(olderInTolerance.dueDate, referenceDate);
    const remaining = Math.max(0, toleranceDays - overdueDays);
    return {
      authorized: true,
      resultCode: 'AUTORIZADO_TOLERANCIA',
      badgeColor: 'yellow',
      headline: 'ACESSO AUTORIZADO — ATENÇÃO',
      message: `Mensalidade ${formatCompetence(olderInTolerance.competenceMonth, olderInTolerance.competenceYear)} em atraso. Paciente ainda está dentro do prazo de tolerância.`,
      blockReason: null,
      daysOverdue: overdueDays,
      toleranceDaysRemaining: remaining,
      blockDate: addCalendarDays(olderInTolerance.dueDate, toleranceDays + 1),
      relevantBilling: olderInTolerance,
      overdueBlockingBillings: [],
    };
  }

  // Current billing is paid (or no billing pending)
  return {
    authorized: true,
    resultCode: 'AUTORIZADO_PAGO',
    badgeColor: 'green',
    headline: 'ACESSO AUTORIZADO',
    message: 'Mensalidade confirmada. Paciente autorizado a utilizar o Raio-X.',
    blockReason: null,
    daysOverdue: 0,
    toleranceDaysRemaining: null,
    blockDate: null,
    relevantBilling: currentBilling,
    overdueBlockingBillings: [],
  };
}
