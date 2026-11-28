import type Database from 'better-sqlite3';
import {
  buildDueDate,
  evaluateAuthorization,
  getCompetenceFromDate,
  type BillingStatus,
  type BillingSummary,
  type OverduePolicy,
  type PersonStatus,
  type PersonType,
} from '../src/domain/rules';

export interface SystemSettingsRow {
  id: number;
  institution_name: string;
  logo_url: string | null;
  default_monthly_amount_cents: number;
  default_due_day: number;
  tolerance_days: number;
  accepted_payment_methods_json: string;
  overdue_policy: OverduePolicy;
  allow_tolerance_usage: number;
  updated_at: string;
}

export function getSettings(db: Database.Database): SystemSettingsRow {
  return db.prepare('SELECT * FROM system_settings WHERE id = 1').get() as SystemSettingsRow;
}

export function logAudit(
  db: Database.Database,
  params: {
    action: string;
    entityType: string;
    entityId?: string | number | null;
    description: string;
    details?: unknown;
    userId?: number | null;
    userName: string;
    userRole: string;
  }
) {
  db.prepare(`
    INSERT INTO audit_logs (
      action, entity_type, entity_id, description, details_json, user_id, user_name, user_role
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.action,
    params.entityType,
    params.entityId !== undefined && params.entityId !== null ? String(params.entityId) : null,
    params.description,
    params.details !== undefined ? JSON.stringify(params.details) : null,
    params.userId ?? null,
    params.userName,
    params.userRole
  );
}

export function getBillingsForPatient(db: Database.Database, patientId: number): BillingSummary[] {
  const rows = db
    .prepare(`
      SELECT id, competence_month, competence_year, amount_cents, due_date, paid_at, status, payment_method
      FROM billing
      WHERE patient_id = ?
      ORDER BY competence_year ASC, competence_month ASC
    `)
    .all(patientId) as Array<{
    id: number;
    competence_month: number;
    competence_year: number;
    amount_cents: number;
    due_date: string;
    paid_at: string | null;
    status: BillingStatus;
    payment_method: string | null;
  }>;

  return rows.map((r) => ({
    id: r.id,
    competenceMonth: r.competence_month,
    competenceYear: r.competence_year,
    amountCents: r.amount_cents,
    dueDate: r.due_date,
    paidAt: r.paid_at,
    status: r.status,
    paymentMethod: r.payment_method,
  }));
}

export function evaluatePatientOrDependentOnServer(
  db: Database.Database,
  params: {
    personType: PersonType;
    personStatus: PersonStatus;
    titularId: number;
    titularStatus: PersonStatus;
    referenceDate?: string;
  }
) {
  const settings = getSettings(db);
  const referenceDate = params.referenceDate || new Date().toISOString().slice(0, 10);
  const billings = getBillingsForPatient(db, params.titularId);

  return {
    settings,
    evaluation: evaluateAuthorization({
      personType: params.personType,
      personStatus: params.personStatus,
      titularStatus: params.titularStatus,
      billings,
      referenceDate,
      toleranceDays: settings.tolerance_days,
      overduePolicy: settings.overdue_policy,
      allowToleranceUsage: settings.allow_tolerance_usage === 1,
    }),
  };
}

export function generateBillingsForCompetence(
  db: Database.Database,
  month: number,
  year: number,
  actor?: { id?: number | null; name: string; role: string }
): number {
  const settings = getSettings(db);
  const activeTitulares = db
    .prepare(`
      SELECT p.id, p.full_name, s.monthly_amount_cents, s.due_day
      FROM patients p
      LEFT JOIN subscriptions s ON s.patient_id = p.id
      WHERE p.status = 'ATIVO'
        AND (s.id IS NULL OR (s.status = 'ATIVA' AND s.auto_generate = 1))
    `)
    .all() as Array<{
    id: number;
    full_name: string;
    monthly_amount_cents: number | null;
    due_day: number | null;
  }>;

  const checkExisting = db.prepare(
    'SELECT id FROM billing WHERE patient_id = ? AND competence_month = ? AND competence_year = ?'
  );

  const insertBilling = db.prepare(`
    INSERT INTO billing (
      patient_id, competence_month, competence_year, amount_cents, due_date,
      status, boleto_id, reference_code, notes
    ) VALUES (?, ?, ?, ?, ?, 'PENDENTE', ?, ?, ?)
  `);

  let created = 0;
  const tx = db.transaction(() => {
    for (const t of activeTitulares) {
      const exists = checkExisting.get(t.id, month, year);
      if (exists) continue;

      const amount = t.monthly_amount_cents ?? settings.default_monthly_amount_cents;
      const dueDay = t.due_day ?? settings.default_due_day;
      const dueDate = buildDueDate(year, month, dueDay);
      const boletoId = `BOL-${year}${String(month).padStart(2, '0')}-${String(t.id).padStart(4, '0')}`;
      const refCode = `RC-${year}${String(month).padStart(2, '0')}-${t.id}`;

      insertBilling.run(
        t.id,
        month,
        year,
        amount,
        dueDate,
        boletoId,
        refCode,
        'Mensalidade gerada automaticamente'
      );
      created++;
    }

    if (created > 0 && actor) {
      logAudit(db, {
        action: 'GERACAO_MENSALIDADES',
        entityType: 'BILLING',
        description: `Geradas ${created} mensalidades para a competência ${String(month).padStart(2, '0')}/${year}.`,
        details: { month, year, created },
        userId: actor.id ?? null,
        userName: actor.name,
        userRole: actor.role,
      });
    }
  });

  tx();
  return created;
}

export function syncSinglePatientBlockStatus(
  db: Database.Database,
  patientId: number,
  actor?: { id?: number | null; name: string; role: string },
  referenceDate?: string
) {
  const patient = db
    .prepare('SELECT id, full_name, status, blocked FROM patients WHERE id = ?')
    .get(patientId) as
    | { id: number; full_name: string; status: PersonStatus; blocked: number }
    | undefined;
  if (!patient) return null;

  const { evaluation } = evaluatePatientOrDependentOnServer(db, {
    personType: 'TITULAR',
    personStatus: patient.status,
    titularId: patient.id,
    titularStatus: patient.status,
    referenceDate,
  });

  const shouldBlock =
    patient.status === 'ATIVO' &&
    !evaluation.authorized &&
    (evaluation.resultCode === 'BLOQUEADO_TOLERANCIA_ENCERRADA' ||
      evaluation.resultCode === 'BLOQUEADO_TITULAR_INADIMPLENTE')
      ? 1
      : 0;

  const nowIso = new Date().toISOString();

  if (shouldBlock === 1 && patient.blocked === 0) {
    db.prepare(`
      UPDATE patients
      SET blocked = 1, blocked_at = ?, block_reason = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(nowIso, evaluation.blockReason, patient.id);

    logAudit(db, {
      action: 'BLOQUEIO_AUTOMATICO',
      entityType: 'PATIENT',
      entityId: patient.id,
      description: `Paciente ${patient.full_name} e dependentes ativos bloqueados automaticamente.`,
      details: { reason: evaluation.blockReason },
      userId: actor?.id ?? null,
      userName: actor?.name || 'Rotina Automática Backend',
      userRole: actor?.role || 'ADMINISTRADOR',
    });
  } else if (shouldBlock === 0 && patient.blocked === 1) {
    db.prepare(`
      UPDATE patients
      SET blocked = 0, unblocked_at = ?, block_reason = NULL, updated_at = datetime('now')
      WHERE id = ?
    `).run(nowIso, patient.id);

    logAudit(db, {
      action: 'LIBERACAO_AUTOMATICA',
      entityType: 'PATIENT',
      entityId: patient.id,
      description: `Paciente ${patient.full_name} e dependentes ativos liberados automaticamente.`,
      userId: actor?.id ?? null,
      userName: actor?.name || 'Rotina Automática Backend',
      userRole: actor?.role || 'ADMINISTRADOR',
    });
  }

  return evaluation;
}

export function runAutomatedBillingAndBlockingEngine(
  db: Database.Database,
  triggerSource = 'SCHEDULER',
  referenceDate?: string
) {
  const today = referenceDate || new Date().toISOString().slice(0, 10);
  const { month, year } = getCompetenceFromDate(today);

  // 1. Auto-generate current competence billings for active titulares
  const generatedBillings = generateBillingsForCompetence(db, month, year, {
    name: `Motor Automático (${triggerSource})`,
    role: 'ADMINISTRADOR',
  });

  // 2. Mark unpaid past-due billings as VENCIDO
  const overdueUpdate = db
    .prepare(`
      UPDATE billing
      SET status = 'VENCIDO', updated_at = datetime('now')
      WHERE status IN ('PENDENTE', 'EMITIDO')
        AND due_date < ?
    `)
    .run(today);

  // 3. Re-evaluate every active titular for automatic blocking / unblocking
  const activePatients = db
    .prepare("SELECT id, blocked FROM patients WHERE status = 'ATIVO'")
    .all() as Array<{ id: number; blocked: number }>;

  let newlyBlocked = 0;
  let newlyUnblocked = 0;

  for (const p of activePatients) {
    const beforeBlocked = p.blocked;
    syncSinglePatientBlockStatus(
      db,
      p.id,
      { name: `Motor Automático (${triggerSource})`, role: 'ADMINISTRADOR' },
      today
    );
    const after = db.prepare('SELECT blocked FROM patients WHERE id = ?').get(p.id) as {
      blocked: number;
    };
    if (beforeBlocked === 0 && after.blocked === 1) newlyBlocked++;
    if (beforeBlocked === 1 && after.blocked === 0) newlyUnblocked++;
  }

  return {
    executedAt: new Date().toISOString(),
    referenceDate: today,
    generatedBillings,
    markedOverdue: overdueUpdate.changes,
    newlyBlocked,
    newlyUnblocked,
  };
}
