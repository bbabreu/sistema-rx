import crypto from 'node:crypto';
import express, { type Router } from 'express';
import type Database from 'better-sqlite3';
import { isValidCpf, normalizeCpf } from '../src/domain/cpf';
import {
  diffCalendarDays,
  formatCompetence,
  getCompetenceFromDate,
  type BillingStatus,
  type OverduePolicy,
  type PersonStatus,
} from '../src/domain/rules';
import {
  createAuthMiddleware,
  signSessionToken,
  verifyPasswordSync,
  type AuthenticatedRequest,
  type UserRole,
} from './auth';
import {
  evaluatePatientOrDependentOnServer,
  generateBillingsForCompetence,
  getSettings,
  logAudit,
  runAutomatedBillingAndBlockingEngine,
  syncSinglePatientBlockStatus,
} from './automation';
import { hashPasswordSync } from './db';

const VALID_ROLES: UserRole[] = ['ADMINISTRADOR', 'ATENDENTE', 'FINANCEIRO'];
const VALID_PAYMENT_METHODS = [
  'PIX',
  'DINHEIRO',
  'CARTAO_CREDITO',
  'CARTAO_DEBITO',
  'BOLETO',
  'OUTROS',
] as const;

function isCpfTaken(
  db: Database.Database,
  cpf: string,
  exclude?: { table: 'patients' | 'dependents'; id: number }
): boolean {
  const pat = db
    .prepare('SELECT id FROM patients WHERE cpf = ?')
    .get(cpf) as { id: number } | undefined;
  if (pat && !(exclude?.table === 'patients' && exclude.id === pat.id)) {
    return true;
  }
  const dep = db
    .prepare('SELECT id FROM dependents WHERE cpf = ?')
    .get(cpf) as { id: number } | undefined;
  if (dep && !(exclude?.table === 'dependents' && exclude.id === dep.id)) {
    return true;
  }
  return false;
}

export function createApiRouter(db: Database.Database): Router {
  const router = express.Router();
  const { requireAuth, requireRole } = createAuthMiddleware(db);

  // ==================== AUTH ROUTES ====================
  router.post('/auth/login', (req, res) => {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
      return res.status(400).json({ error: 'Informe e-mail e senha.' });
    }

    const user = db
      .prepare('SELECT id, name, email, password_hash, role, active FROM users WHERE email = ?')
      .get(email.trim().toLowerCase()) as
      | {
          id: number;
          name: string;
          email: string;
          password_hash: string;
          role: UserRole;
          active: number;
        }
      | undefined;

    if (!user || !verifyPasswordSync(password, user.password_hash)) {
      return res.status(401).json({ error: 'E-mail ou senha inválidos.' });
    }

    if (user.active !== 1) {
      return res.status(403).json({ error: 'Usuário desativado. Procure o administrador.' });
    }

    const authUser = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    };
    const token = signSessionToken(authUser);

    logAudit(db, {
      action: 'LOGIN',
      entityType: 'USER',
      entityId: user.id,
      description: `Login realizado por ${user.name} (${user.role}).`,
      userId: user.id,
      userName: user.name,
      userRole: user.role,
    });

    return res.json({ token, user: authUser });
  });

  router.post('/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.user) {
      logAudit(db, {
        action: 'LOGOUT',
        entityType: 'USER',
        entityId: req.user.id,
        description: `Logout realizado por ${req.user.name}.`,
        userId: req.user.id,
        userName: req.user.name,
        userRole: req.user.role,
      });
    }
    return res.json({ ok: true });
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const settings = getSettings(db);
    return res.json({
      user: req.user,
      institution: {
        name: settings.institution_name,
        logoUrl: settings.logo_url,
      },
    });
  });

  router.post('/auth/forgot-password', (req, res) => {
    const { email } = req.body ?? {};
    if (typeof email !== 'string' || !email.trim()) {
      return res.status(400).json({ error: 'Informe o e-mail cadastrado.' });
    }
    const user = db
      .prepare('SELECT id, name, email, active FROM users WHERE email = ?')
      .get(email.trim().toLowerCase()) as
      | { id: number; name: string; email: string; active: number }
      | undefined;

    if (!user || user.active !== 1) {
      // Return neutral confirmation while not issuing a token
      return res.json({
        message: 'Se o e-mail estiver ativo no sistema, um código de recuperação foi gerado.',
      });
    }

    const resetToken = crypto.randomBytes(4).toString('hex').toUpperCase();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    db.prepare('UPDATE users SET reset_token = ?, reset_expires_at = ? WHERE id = ?').run(
      resetToken,
      expiresAt,
      user.id
    );

    logAudit(db, {
      action: 'SOLICITACAO_RECUPERACAO_SENHA',
      entityType: 'USER',
      entityId: user.id,
      description: `Solicitação de recuperação de senha para ${user.email}.`,
      userId: user.id,
      userName: user.name,
      userRole: 'SISTEMA',
    });

    return res.json({
      message:
        'Código de recuperação gerado com validade de 30 minutos. Utilize o código abaixo para definir uma nova senha.',
      recoveryCodePreview: resetToken,
    });
  });

  router.post('/auth/reset-password', (req, res) => {
    const { email, token, newPassword } = req.body ?? {};
    if (
      typeof email !== 'string' ||
      typeof token !== 'string' ||
      typeof newPassword !== 'string' ||
      newPassword.length < 6
    ) {
      return res
        .status(400)
        .json({ error: 'Informe e-mail, código de recuperação e senha com ao menos 6 caracteres.' });
    }

    const user = db
      .prepare(
        'SELECT id, name, email, reset_token, reset_expires_at FROM users WHERE email = ?'
      )
      .get(email.trim().toLowerCase()) as
      | {
          id: number;
          name: string;
          email: string;
          reset_token: string | null;
          reset_expires_at: string | null;
        }
      | undefined;

    if (
      !user ||
      !user.reset_token ||
      !user.reset_expires_at ||
      user.reset_token !== token.trim().toUpperCase() ||
      new Date(user.reset_expires_at).getTime() < Date.now()
    ) {
      return res.status(400).json({ error: 'Código de recuperação inválido ou expirado.' });
    }

    db.prepare(`
      UPDATE users
      SET password_hash = ?, reset_token = NULL, reset_expires_at = NULL, updated_at = datetime('now')
      WHERE id = ?
    `).run(hashPasswordSync(newPassword), user.id);

    logAudit(db, {
      action: 'SENHA_REDEFINIDA',
      entityType: 'USER',
      entityId: user.id,
      description: `Senha redefinida via recuperação para ${user.email}.`,
      userId: user.id,
      userName: user.name,
      userRole: 'SISTEMA',
    });

    return res.json({ message: 'Senha atualizada com sucesso. Você já pode fazer login.' });
  });

  // ==================== USERS CRUD (ADMINISTRADOR) ====================
  router.get('/users', requireAuth, requireRole('ADMINISTRADOR'), (_req, res) => {
    const rows = db
      .prepare(
        'SELECT id, name, email, role, active, created_at, updated_at FROM users ORDER BY id ASC'
      )
      .all();
    return res.json({ users: rows });
  });

  router.post('/users', requireAuth, requireRole('ADMINISTRADOR'), (req: AuthenticatedRequest, res) => {
    const { name, email, password, role } = req.body ?? {};
    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof email !== 'string' ||
      !email.includes('@') ||
      typeof password !== 'string' ||
      password.length < 6 ||
      !VALID_ROLES.includes(role)
    ) {
      return res.status(400).json({
        error: 'Dados inválidos. Informe nome, e-mail válido, senha (>= 6 caracteres) e perfil.',
      });
    }

    const cleanEmail = email.trim().toLowerCase();
    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
    if (exists) {
      return res.status(409).json({ error: 'Já existe um usuário cadastrado com este e-mail.' });
    }

    const info = db
      .prepare('INSERT INTO users (name, email, password_hash, role, active) VALUES (?, ?, ?, ?, 1)')
      .run(name.trim(), cleanEmail, hashPasswordSync(password), role);

    logAudit(db, {
      action: 'CRIAR_USUARIO',
      entityType: 'USER',
      entityId: Number(info.lastInsertRowid),
      description: `Usuário ${name.trim()} (${role}) cadastrado.`,
      userId: req.user!.id,
      userName: req.user!.name,
      userRole: req.user!.role,
    });

    const created = db
      .prepare('SELECT id, name, email, role, active, created_at FROM users WHERE id = ?')
      .get(info.lastInsertRowid);
    return res.status(201).json({ user: created });
  });

  router.put('/users/:id', requireAuth, requireRole('ADMINISTRADOR'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const { name, email, role, password } = req.body ?? {};
    const existing = db.prepare('SELECT id, email FROM users WHERE id = ?').get(id) as
      | { id: number; email: string }
      | undefined;
    if (!existing) return res.status(404).json({ error: 'Usuário não encontrado.' });

    if (
      typeof name !== 'string' ||
      !name.trim() ||
      typeof email !== 'string' ||
      !email.includes('@') ||
      !VALID_ROLES.includes(role)
    ) {
      return res.status(400).json({ error: 'Dados inválidos para atualização do usuário.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const dup = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(cleanEmail, id);
    if (dup) {
      return res.status(409).json({ error: 'E-mail já utilizado por outro usuário.' });
    }

    if (typeof password === 'string' && password.length > 0) {
      if (password.length < 6) {
        return res.status(400).json({ error: 'A nova senha deve ter no mínimo 6 caracteres.' });
      }
      db.prepare(`
        UPDATE users SET name = ?, email = ?, role = ?, password_hash = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(name.trim(), cleanEmail, role, hashPasswordSync(password), id);
    } else {
      db.prepare(`
        UPDATE users SET name = ?, email = ?, role = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(name.trim(), cleanEmail, role, id);
    }

    logAudit(db, {
      action: 'EDITAR_USUARIO',
      entityType: 'USER',
      entityId: id,
      description: `Usuário ${name.trim()} (${role}) atualizado.`,
      userId: req.user!.id,
      userName: req.user!.name,
      userRole: req.user!.role,
    });

    const updated = db
      .prepare('SELECT id, name, email, role, active, created_at, updated_at FROM users WHERE id = ?')
      .get(id);
    return res.json({ user: updated });
  });

  router.patch(
    '/users/:id/toggle-active',
    requireAuth,
    requireRole('ADMINISTRADOR'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      if (id === req.user!.id) {
        return res.status(400).json({ error: 'Você não pode desativar seu próprio usuário.' });
      }
      const existing = db.prepare('SELECT id, name, active FROM users WHERE id = ?').get(id) as
        | { id: number; name: string; active: number }
        | undefined;
      if (!existing) return res.status(404).json({ error: 'Usuário não encontrado.' });

      const nextActive = existing.active === 1 ? 0 : 1;
      db.prepare("UPDATE users SET active = ?, updated_at = datetime('now') WHERE id = ?").run(
        nextActive,
        id
      );

      logAudit(db, {
        action: nextActive === 1 ? 'ATIVAR_USUARIO' : 'DESATIVAR_USUARIO',
        entityType: 'USER',
        entityId: id,
        description: `Usuário ${existing.name} ${nextActive === 1 ? 'ativado' : 'desativado'}.`,
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
      });

      return res.json({ id, active: nextActive });
    }
  );

  // ==================== DASHBOARD ====================
  router.get('/dashboard', requireAuth, (_req, res) => {
    const today = new Date().toISOString().slice(0, 10);
    const { month: curM, year: curY } = getCompetenceFromDate(today);
    const settings = getSettings(db);

    const patients = db.prepare('SELECT * FROM patients').all() as Array<{
      id: number;
      full_name: string;
      cpf: string;
      status: PersonStatus;
      blocked: number;
      blocked_at: string | null;
      block_reason: string | null;
      created_at: string;
    }>;

    const dependents = db
      .prepare(
        'SELECT d.*, p.status as titular_status, p.blocked as titular_blocked FROM dependents d JOIN patients p ON p.id = d.titular_id'
      )
      .all() as Array<{
      id: number;
      titular_id: number;
      status: PersonStatus;
      titular_status: PersonStatus;
      titular_blocked: number;
    }>;

    const totalPatients = patients.length;
    const totalDependents = dependents.length;
    const totalPeople = totalPatients + totalDependents;
    const activePatients = patients.filter((p) => p.status === 'ATIVO').length;

    let authorizedPeople = 0;
    let blockedPeople = 0;
    let tolerancePatientsCount = 0;
    let blockedPatientsCount = 0;

    const nearBlockAlerts: Array<{
      patientId: number;
      name: string;
      cpf: string;
      daysOverdue: number;
      daysRemaining: number;
      dueDate: string;
    }> = [];

    const overdueAlerts: Array<{
      patientId: number;
      name: string;
      cpf: string;
      daysOverdue: number;
      dueDate: string;
      competence: string;
      amountCents: number;
    }> = [];

    const blockedAlerts: Array<{
      patientId: number;
      name: string;
      cpf: string;
      blockReason: string;
      blockedAt: string | null;
    }> = [];

    const patEvalMap = new Map<number, ReturnType<typeof evaluatePatientOrDependentOnServer>['evaluation']>();

    for (const p of patients) {
      const { evaluation } = evaluatePatientOrDependentOnServer(db, {
        personType: 'TITULAR',
        personStatus: p.status,
        titularId: p.id,
        titularStatus: p.status,
        referenceDate: today,
      });
      patEvalMap.set(p.id, evaluation);

      if (p.status === 'ATIVO') {
        if (evaluation.authorized) {
          authorizedPeople++;
          if (evaluation.resultCode === 'AUTORIZADO_TOLERANCIA' && evaluation.relevantBilling) {
            tolerancePatientsCount++;
            overdueAlerts.push({
              patientId: p.id,
              name: p.full_name,
              cpf: p.cpf,
              daysOverdue: evaluation.daysOverdue,
              dueDate: evaluation.relevantBilling.dueDate,
              competence: formatCompetence(
                evaluation.relevantBilling.competenceMonth,
                evaluation.relevantBilling.competenceYear
              ),
              amountCents: evaluation.relevantBilling.amountCents,
            });
            if ((evaluation.toleranceDaysRemaining ?? 99) <= 3) {
              nearBlockAlerts.push({
                patientId: p.id,
                name: p.full_name,
                cpf: p.cpf,
                daysOverdue: evaluation.daysOverdue,
                daysRemaining: evaluation.toleranceDaysRemaining ?? 0,
                dueDate: evaluation.relevantBilling.dueDate,
              });
            }
          }
        } else {
          blockedPeople++;
          blockedPatientsCount++;
          blockedAlerts.push({
            patientId: p.id,
            name: p.full_name,
            cpf: p.cpf,
            blockReason: evaluation.blockReason || 'Bloqueado por inadimplência.',
            blockedAt: p.blocked_at,
          });
        }
      }
    }

    for (const d of dependents) {
      if (d.status === 'ATIVO' && d.titular_status === 'ATIVO') {
        const titEval = patEvalMap.get(d.titular_id);
        if (titEval?.authorized) authorizedPeople++;
        else blockedPeople++;
      }
    }

    const currentBillings = db
      .prepare(
        "SELECT b.*, p.full_name, p.cpf FROM billing b JOIN patients p ON p.id = b.patient_id WHERE b.competence_month = ? AND b.competence_year = ? AND b.status != 'CANCELADO'"
      )
      .all(curM, curY) as Array<{
      id: number;
      patient_id: number;
      full_name: string;
      cpf: string;
      amount_cents: number;
      due_date: string;
      status: BillingStatus;
    }>;

    const paidThisMonthCount = currentBillings.filter((b) => b.status === 'PAGO').length;
    const pendingThisMonthCount = currentBillings.filter((b) => b.status !== 'PAGO').length;

    const monthRevenueRow = db
      .prepare(`
        SELECT COALESCE(SUM(amount_cents), 0) as total
        FROM payments
        WHERE competence_month = ? AND competence_year = ?
      `)
      .get(curM, curY) as { total: number };

    // Alerts: upcoming due dates within next 5 days (unpaid)
    const upcomingDueAlerts = db
      .prepare(`
        SELECT b.id, b.patient_id, p.full_name, p.cpf, b.amount_cents, b.due_date, b.competence_month, b.competence_year
        FROM billing b
        JOIN patients p ON p.id = b.patient_id
        WHERE b.status IN ('PENDENTE', 'EMITIDO')
          AND b.due_date >= ?
          AND p.status = 'ATIVO'
        ORDER BY b.due_date ASC
      `)
      .all(today)
      .filter((row: any) => diffCalendarDays(today, row.due_date) <= 5)
      .slice(0, 8);

    const recentPayments = db
      .prepare(`
        SELECT py.*, p.full_name
        FROM payments py
        JOIN patients p ON p.id = py.patient_id
        ORDER BY py.payment_date DESC, py.id DESC
        LIMIT 8
      `)
      .all();

    // Build 6-month series for charts
    const monthsSeries: Array<{
      label: string;
      month: number;
      year: number;
      revenueCents: number;
      paymentsCount: number;
      newPatients: number;
      paidBillings: number;
      overdueBillings: number;
      xrayCount: number;
    }> = [];

    for (let delta = -5; delta <= 0; delta++) {
      const dt = new Date(Date.UTC(curY, curM - 1 + delta, 1));
      const m = dt.getUTCMonth() + 1;
      const y = dt.getUTCFullYear();
      const ymPrefix = `${y}-${String(m).padStart(2, '0')}`;

      const rev = db
        .prepare(
          'SELECT COALESCE(SUM(amount_cents), 0) as total, COUNT(*) as cnt FROM payments WHERE competence_month = ? AND competence_year = ?'
        )
        .get(m, y) as { total: number; cnt: number };

      const newPats = db
        .prepare("SELECT COUNT(*) as cnt FROM patients WHERE substr(created_at, 1, 7) = ?")
        .get(ymPrefix) as { cnt: number };

      const paidB = db
        .prepare(
          "SELECT COUNT(*) as cnt FROM billing WHERE competence_month = ? AND competence_year = ? AND status = 'PAGO'"
        )
        .get(m, y) as { cnt: number };

      const overdueB = db
        .prepare(
          "SELECT COUNT(*) as cnt FROM billing WHERE competence_month = ? AND competence_year = ? AND status IN ('VENCIDO', 'PENDENTE', 'EMITIDO') AND due_date < ?"
        )
        .get(m, y, today) as { cnt: number };

      const xrays = db
        .prepare('SELECT COUNT(*) as cnt FROM xray_usage WHERE competence_month = ? AND competence_year = ?')
        .get(m, y) as { cnt: number };

      monthsSeries.push({
        label: formatCompetence(m, y),
        month: m,
        year: y,
        revenueCents: rev.total,
        paymentsCount: rev.cnt,
        newPatients: newPats.cnt,
        paidBillings: paidB.cnt,
        overdueBillings: overdueB.cnt,
        xrayCount: xrays.cnt,
      });
    }

    const paymentByMethod = db
      .prepare(`
        SELECT payment_method as method, COUNT(*) as count, COALESCE(SUM(amount_cents), 0) as total_cents
        FROM payments
        GROUP BY payment_method
        ORDER BY total_cents DESC
      `)
      .all();

    return res.json({
      kpis: {
        totalPatients,
        totalDependents,
        totalPeople,
        activePatients,
        delinquentPatients: tolerancePatientsCount + blockedPatientsCount,
        paidThisMonthCount,
        pendingThisMonthCount,
        monthRevenueCents: monthRevenueRow.total,
        authorizedPeople,
        blockedPeople,
        tolerancePatientsCount,
        blockedPatientsCount,
      },
      charts: {
        monthsSeries,
        paymentByMethod,
      },
      alerts: {
        upcomingDue: upcomingDueAlerts,
        overdueInTolerance: overdueAlerts,
        nearBlock: nearBlockAlerts,
        blocked: blockedAlerts,
        recentPayments,
      },
      settings: {
        toleranceDays: settings.tolerance_days,
        institutionName: settings.institution_name,
      },
    });
  });

  // ==================== PATIENTS (TITULARES) ====================
  router.get('/patients', requireAuth, (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';
    const blocked = typeof req.query.blocked === 'string' ? req.query.blocked : 'ALL';
    const today = new Date().toISOString().slice(0, 10);

    const rows = db
      .prepare(`
        SELECT p.*, s.monthly_amount_cents, s.due_day,
          (SELECT COUNT(*) FROM dependents d WHERE d.titular_id = p.id AND d.status = 'ATIVO') as active_dependents_count
        FROM patients p
        LEFT JOIN subscriptions s ON s.patient_id = p.id
        ORDER BY p.full_name ASC
      `)
      .all() as Array<any>;

    const normSearchCpf = normalizeCpf(search);
    const enriched = rows
      .map((row) => {
        const { evaluation } = evaluatePatientOrDependentOnServer(db, {
          personType: 'TITULAR',
          personStatus: row.status,
          titularId: row.id,
          titularStatus: row.status,
          referenceDate: today,
        });
        return {
          ...row,
          authorization: evaluation,
        };
      })
      .filter((item) => {
        if (status !== 'ALL' && item.status !== status) return false;
        if (blocked === 'BLOCKED' && item.authorization.authorized) return false;
        if (blocked === 'AUTHORIZED' && !item.authorization.authorized) return false;
        if (blocked === 'TOLERANCE' && item.authorization.resultCode !== 'AUTORIZADO_TOLERANCIA') {
          return false;
        }
        if (search) {
          const nameMatch = item.full_name.toLowerCase().includes(search.toLowerCase());
          const cpfMatch = normSearchCpf.length > 0 && item.cpf.includes(normSearchCpf);
          if (!nameMatch && !cpfMatch) return false;
        }
        return true;
      });

    return res.json({ patients: enriched });
  });

  router.get('/patients/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const patient = db
      .prepare(`
        SELECT p.*, s.monthly_amount_cents, s.due_day, s.auto_generate, s.status as subscription_status
        FROM patients p
        LEFT JOIN subscriptions s ON s.patient_id = p.id
        WHERE p.id = ?
      `)
      .get(id) as any;

    if (!patient) return res.status(404).json({ error: 'Paciente titular não encontrado.' });

    const dependents = db
      .prepare('SELECT * FROM dependents WHERE titular_id = ? ORDER BY full_name ASC')
      .all(id);
    const billings = db
      .prepare(
        'SELECT * FROM billing WHERE patient_id = ? ORDER BY competence_year DESC, competence_month DESC'
      )
      .all(id);
    const payments = db
      .prepare('SELECT * FROM payments WHERE patient_id = ? ORDER BY payment_date DESC, id DESC')
      .all(id);
    const xrayUsages = db
      .prepare('SELECT * FROM xray_usage WHERE patient_id = ? ORDER BY used_at DESC, id DESC')
      .all(id);
    const queries = db
      .prepare(
        'SELECT * FROM cpf_queries WHERE queried_cpf = ? OR person_id = ? ORDER BY queried_at DESC LIMIT 50'
      )
      .all(patient.cpf, id);

    const { evaluation } = evaluatePatientOrDependentOnServer(db, {
      personType: 'TITULAR',
      personStatus: patient.status,
      titularId: patient.id,
      titularStatus: patient.status,
    });

    return res.json({
      patient: { ...patient, authorization: evaluation },
      dependents,
      billings,
      payments,
      xrayUsages,
      queries,
    });
  });

  router.post(
    '/patients',
    requireAuth,
    requireRole('ADMINISTRADOR', 'FINANCEIRO'),
    (req: AuthenticatedRequest, res) => {
      const body = req.body ?? {};
      const cpf = normalizeCpf(String(body.cpf || ''));
      if (!isValidCpf(cpf)) {
        return res.status(400).json({ error: 'CPF inválido. Verifique os dígitos informados.' });
      }
      if (isCpfTaken(db, cpf)) {
        return res
          .status(409)
          .json({ error: 'Já existe um titular ou dependente cadastrado com este CPF.' });
      }

      if (!body.full_name || !body.birth_date || !body.gender || !body.phone) {
        return res.status(400).json({
          error: 'Preencha os campos obrigatórios: Nome completo, CPF, Data de nascimento, Sexo e Telefone.',
        });
      }

      const settings = getSettings(db);
      const monthlyAmountCents = Number(body.monthly_amount_cents) || settings.default_monthly_amount_cents;
      const dueDay = Math.min(28, Math.max(1, Number(body.due_day) || settings.default_due_day));
      const status: PersonStatus = body.status === 'INATIVO' ? 'INATIVO' : 'ATIVO';

      let patientId = 0;
      const tx = db.transaction(() => {
        const info = db
          .prepare(`
            INSERT INTO patients (
              full_name, cpf, birth_date, gender, phone, email, cep, address,
              number, complement, neighborhood, city, state, status, notes, is_demo
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
          `)
          .run(
            String(body.full_name).trim(),
            cpf,
            String(body.birth_date),
            String(body.gender),
            String(body.phone).trim(),
            body.email ? String(body.email).trim() : null,
            body.cep ? String(body.cep).trim() : null,
            body.address ? String(body.address).trim() : null,
            body.number ? String(body.number).trim() : null,
            body.complement ? String(body.complement).trim() : null,
            body.neighborhood ? String(body.neighborhood).trim() : null,
            body.city ? String(body.city).trim() : null,
            body.state ? String(body.state).trim() : null,
            status,
            body.notes ? String(body.notes).trim() : null
          );
        patientId = Number(info.lastInsertRowid);

        db.prepare(`
          INSERT INTO subscriptions (patient_id, monthly_amount_cents, due_day, auto_generate, status)
          VALUES (?, ?, ?, 1, ?)
        `).run(patientId, monthlyAmountCents, dueDay, status === 'ATIVO' ? 'ATIVA' : 'CANCELADA');

        logAudit(db, {
          action: 'CADASTRAR_PACIENTE',
          entityType: 'PATIENT',
          entityId: patientId,
          description: `Paciente titular ${String(body.full_name).trim()} cadastrado.`,
          details: { cpf, monthlyAmountCents, dueDay },
          userId: req.user!.id,
          userName: req.user!.name,
          userRole: req.user!.role,
        });
      });

      tx();

      if (status === 'ATIVO') {
        const { month, year } = getCompetenceFromDate(new Date().toISOString().slice(0, 10));
        generateBillingsForCompetence(db, month, year, req.user!);
        syncSinglePatientBlockStatus(db, patientId, req.user!);
      }

      const created = db.prepare('SELECT * FROM patients WHERE id = ?').get(patientId);
      return res.status(201).json({ patient: created });
    }
  );

  router.put(
    '/patients/:id',
    requireAuth,
    requireRole('ADMINISTRADOR', 'FINANCEIRO'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM patients WHERE id = ?').get(id) as any;
      if (!existing) return res.status(404).json({ error: 'Paciente não encontrado.' });

      const body = req.body ?? {};
      const cpf = normalizeCpf(String(body.cpf || existing.cpf));
      if (!isValidCpf(cpf)) {
        return res.status(400).json({ error: 'CPF inválido.' });
      }
      if (isCpfTaken(db, cpf, { table: 'patients', id })) {
        return res.status(409).json({ error: 'Este CPF já pertence a outro titular ou dependente.' });
      }

      if (!body.full_name || !body.birth_date || !body.gender || !body.phone) {
        return res.status(400).json({ error: 'Campos obrigatórios não preenchidos.' });
      }

      const status: PersonStatus = body.status === 'INATIVO' ? 'INATIVO' : 'ATIVO';
      const settings = getSettings(db);
      const monthlyAmountCents = Number(body.monthly_amount_cents) || settings.default_monthly_amount_cents;
      const dueDay = Math.min(28, Math.max(1, Number(body.due_day) || settings.default_due_day));

      const tx = db.transaction(() => {
        db.prepare(`
          UPDATE patients SET
            full_name = ?, cpf = ?, birth_date = ?, gender = ?, phone = ?, email = ?,
            cep = ?, address = ?, number = ?, complement = ?, neighborhood = ?,
            city = ?, state = ?, status = ?, notes = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(
          String(body.full_name).trim(),
          cpf,
          String(body.birth_date),
          String(body.gender),
          String(body.phone).trim(),
          body.email ? String(body.email).trim() : null,
          body.cep ? String(body.cep).trim() : null,
          body.address ? String(body.address).trim() : null,
          body.number ? String(body.number).trim() : null,
          body.complement ? String(body.complement).trim() : null,
          body.neighborhood ? String(body.neighborhood).trim() : null,
          body.city ? String(body.city).trim() : null,
          body.state ? String(body.state).trim() : null,
          status,
          body.notes ? String(body.notes).trim() : null,
          id
        );

        db.prepare(`
          INSERT INTO subscriptions (patient_id, monthly_amount_cents, due_day, auto_generate, status)
          VALUES (?, ?, ?, 1, ?)
          ON CONFLICT(patient_id) DO UPDATE SET
            monthly_amount_cents = excluded.monthly_amount_cents,
            due_day = excluded.due_day,
            status = excluded.status,
            updated_at = datetime('now')
        `).run(id, monthlyAmountCents, dueDay, status === 'ATIVO' ? 'ATIVA' : 'CANCELADA');

        logAudit(db, {
          action: 'EDITAR_PACIENTE',
          entityType: 'PATIENT',
          entityId: id,
          description: `Cadastro do titular ${String(body.full_name).trim()} atualizado.`,
          userId: req.user!.id,
          userName: req.user!.name,
          userRole: req.user!.role,
        });
      });

      tx();
      syncSinglePatientBlockStatus(db, id, req.user!);
      const updated = db.prepare('SELECT * FROM patients WHERE id = ?').get(id);
      return res.json({ patient: updated });
    }
  );

  router.patch(
    '/patients/:id/status',
    requireAuth,
    requireRole('ADMINISTRADOR', 'FINANCEIRO'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM patients WHERE id = ?').get(id) as any;
      if (!existing) return res.status(404).json({ error: 'Paciente não encontrado.' });

      const nextStatus: PersonStatus = req.body?.status === 'INATIVO' ? 'INATIVO' : 'ATIVO';
      db.prepare("UPDATE patients SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
        nextStatus,
        id
      );
      db.prepare(
        "UPDATE subscriptions SET status = ?, updated_at = datetime('now') WHERE patient_id = ?"
      ).run(nextStatus === 'ATIVO' ? 'ATIVA' : 'CANCELADA', id);

      logAudit(db, {
        action: nextStatus === 'ATIVO' ? 'REATIVAR_PACIENTE' : 'INATIVAR_PACIENTE',
        entityType: 'PATIENT',
        entityId: id,
        description: `Paciente ${existing.full_name} marcado como ${nextStatus}. Histórico preservado.`,
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
      });

      return res.json({ id, status: nextStatus });
    }
  );

  // ==================== DEPENDENTS ====================
  router.get('/dependents', requireAuth, (req, res) => {
    const titularId = req.query.titularId ? Number(req.query.titularId) : null;
    const rows = titularId
      ? db
          .prepare(
            'SELECT d.*, p.full_name as titular_name, p.cpf as titular_cpf, p.status as titular_status FROM dependents d JOIN patients p ON p.id = d.titular_id WHERE d.titular_id = ? ORDER BY d.full_name ASC'
          )
          .all(titularId)
      : db
          .prepare(
            'SELECT d.*, p.full_name as titular_name, p.cpf as titular_cpf, p.status as titular_status FROM dependents d JOIN patients p ON p.id = d.titular_id ORDER BY d.full_name ASC'
          )
          .all();
    return res.json({ dependents: rows });
  });

  router.post(
    '/dependents',
    requireAuth,
    requireRole('ADMINISTRADOR', 'FINANCEIRO'),
    (req: AuthenticatedRequest, res) => {
      const body = req.body ?? {};
      const titularId = Number(body.titular_id);
      const titular = db.prepare('SELECT id, full_name FROM patients WHERE id = ?').get(titularId) as
        | { id: number; full_name: string }
        | undefined;
      if (!titular) {
        return res
          .status(400)
          .json({ error: 'Todo dependente deve estar vinculado a um paciente titular válido.' });
      }

      const cpf = normalizeCpf(String(body.cpf || ''));
      if (!isValidCpf(cpf)) {
        return res.status(400).json({ error: 'CPF do dependente inválido.' });
      }
      if (isCpfTaken(db, cpf)) {
        return res
          .status(409)
          .json({ error: 'CPF já cadastrado para outro titular ou dependente.' });
      }

      if (!body.full_name || !body.birth_date || !body.gender || !body.relationship) {
        return res.status(400).json({
          error: 'Preencha Nome completo, CPF, Data de nascimento, Sexo e Grau de parentesco.',
        });
      }

      const status: PersonStatus = body.status === 'INATIVO' ? 'INATIVO' : 'ATIVO';

      const info = db
        .prepare(`
          INSERT INTO dependents (
            titular_id, full_name, cpf, birth_date, gender, relationship, phone, email, status, is_demo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
        `)
        .run(
          titularId,
          String(body.full_name).trim(),
          cpf,
          String(body.birth_date),
          String(body.gender),
          String(body.relationship).trim(),
          body.phone ? String(body.phone).trim() : null,
          body.email ? String(body.email).trim() : null,
          status
        );

      logAudit(db, {
        action: 'CADASTRAR_DEPENDENTE',
        entityType: 'DEPENDENT',
        entityId: Number(info.lastInsertRowid),
        description: `Dependente ${String(body.full_name).trim()} vinculado ao titular ${titular.full_name}.`,
        details: { titularId, cpf },
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
      });

      const created = db.prepare('SELECT * FROM dependents WHERE id = ?').get(info.lastInsertRowid);
      return res.status(201).json({ dependent: created });
    }
  );

  router.put(
    '/dependents/:id',
    requireAuth,
    requireRole('ADMINISTRADOR', 'FINANCEIRO'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM dependents WHERE id = ?').get(id) as any;
      if (!existing) return res.status(404).json({ error: 'Dependente não encontrado.' });

      const body = req.body ?? {};
      const cpf = normalizeCpf(String(body.cpf || existing.cpf));
      if (!isValidCpf(cpf)) return res.status(400).json({ error: 'CPF inválido.' });
      if (isCpfTaken(db, cpf, { table: 'dependents', id })) {
        return res.status(409).json({ error: 'CPF já cadastrado para outra pessoa.' });
      }

      const status: PersonStatus = body.status === 'INATIVO' ? 'INATIVO' : 'ATIVO';

      db.prepare(`
        UPDATE dependents SET
          full_name = ?, cpf = ?, birth_date = ?, gender = ?, relationship = ?,
          phone = ?, email = ?, status = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(
        String(body.full_name || existing.full_name).trim(),
        cpf,
        String(body.birth_date || existing.birth_date),
        String(body.gender || existing.gender),
        String(body.relationship || existing.relationship).trim(),
        body.phone !== undefined ? (body.phone ? String(body.phone).trim() : null) : existing.phone,
        body.email !== undefined ? (body.email ? String(body.email).trim() : null) : existing.email,
        status,
        id
      );

      logAudit(db, {
        action: 'EDITAR_DEPENDENTE',
        entityType: 'DEPENDENT',
        entityId: id,
        description: `Dependente ${String(body.full_name || existing.full_name).trim()} atualizado.`,
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
      });

      const updated = db.prepare('SELECT * FROM dependents WHERE id = ?').get(id);
      return res.json({ dependent: updated });
    }
  );

  router.patch(
    '/dependents/:id/status',
    requireAuth,
    requireRole('ADMINISTRADOR', 'FINANCEIRO'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      const existing = db.prepare('SELECT * FROM dependents WHERE id = ?').get(id) as any;
      if (!existing) return res.status(404).json({ error: 'Dependente não encontrado.' });

      const status: PersonStatus = req.body?.status === 'INATIVO' ? 'INATIVO' : 'ATIVO';
      db.prepare("UPDATE dependents SET status = ?, updated_at = datetime('now') WHERE id = ?").run(
        status,
        id
      );

      logAudit(db, {
        action: status === 'ATIVO' ? 'ATIVAR_DEPENDENTE' : 'INATIVAR_DEPENDENTE',
        entityType: 'DEPENDENT',
        entityId: id,
        description: `Dependente ${existing.full_name} alterado para ${status}.`,
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
      });

      return res.json({ id, status });
    }
  );

  router.post(
    '/dependents/:id/transfer',
    requireAuth,
    requireRole('ADMINISTRADOR'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      const newTitularId = Number(req.body?.new_titular_id);
      const reason = String(req.body?.reason || '').trim();

      if (!reason) {
        return res
          .status(400)
          .json({ error: 'Informe o motivo administrativo para transferência de vínculo.' });
      }

      const dep = db.prepare('SELECT * FROM dependents WHERE id = ?').get(id) as any;
      if (!dep) return res.status(404).json({ error: 'Dependente não encontrado.' });

      const newTitular = db.prepare('SELECT id, full_name FROM patients WHERE id = ?').get(newTitularId) as
        | { id: number; full_name: string }
        | undefined;
      if (!newTitular) return res.status(404).json({ error: 'Novo titular não encontrado.' });

      const oldTitular = db.prepare('SELECT full_name FROM patients WHERE id = ?').get(dep.titular_id) as {
        full_name: string;
      };

      db.prepare("UPDATE dependents SET titular_id = ?, updated_at = datetime('now') WHERE id = ?").run(
        newTitularId,
        id
      );

      logAudit(db, {
        action: 'TRANSFERIR_DEPENDENTE',
        entityType: 'DEPENDENT',
        entityId: id,
        description: `Dependente ${dep.full_name} transferido de ${oldTitular?.full_name} para ${newTitular.full_name}. Motivo: ${reason}`,
        details: { fromTitularId: dep.titular_id, toTitularId: newTitularId, reason },
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
      });

      return res.json({ ok: true, id, titular_id: newTitularId });
    }
  );

  // ==================== BILLINGS (MENSALIDADES & BOLETOS) ====================
  router.get(
    '/billings',
    requireAuth,
    requireRole('ADMINISTRADOR', 'FINANCEIRO'),
    (req, res) => {
      const patientId = req.query.patientId ? Number(req.query.patientId) : null;
      const month = req.query.month ? Number(req.query.month) : null;
      const year = req.query.year ? Number(req.query.year) : null;
      const status = typeof req.query.status === 'string' ? req.query.status : 'ALL';
      const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
      const today = new Date().toISOString().slice(0, 10);
      const settings = getSettings(db);

      const rows = db
        .prepare(`
          SELECT b.*, p.full_name as patient_name, p.cpf as patient_cpf, p.status as patient_status
          FROM billing b
          JOIN patients p ON p.id = b.patient_id
          ORDER BY b.competence_year DESC, b.competence_month DESC, p.full_name ASC
        `)
        .all() as Array<any>;

      const normCpf = normalizeCpf(search);
      const filtered = rows
        .map((b) => {
          const daysOverdue =
            b.status !== 'PAGO' && b.status !== 'CANCELADO'
              ? Math.max(0, diffCalendarDays(b.due_date, today))
              : 0;
          const inTolerance =
            b.status !== 'PAGO' &&
            b.status !== 'CANCELADO' &&
            daysOverdue > 0 &&
            daysOverdue <= settings.tolerance_days;
          const pastTolerance =
            b.status !== 'PAGO' &&
            b.status !== 'CANCELADO' &&
            daysOverdue > settings.tolerance_days;
          return {
            ...b,
            days_overdue: daysOverdue,
            in_tolerance: inTolerance,
            past_tolerance: pastTolerance,
            tolerance_days_remaining: inTolerance
              ? Math.max(0, settings.tolerance_days - daysOverdue)
              : null,
          };
        })
        .filter((b) => {
          if (patientId && b.patient_id !== patientId) return false;
          if (month && b.competence_month !== month) return false;
          if (year && b.competence_year !== year) return false;
          if (status !== 'ALL' && b.status !== status) return false;
          if (search) {
            const nameMatch = b.patient_name.toLowerCase().includes(search.toLowerCase());
            const cpfMatch = normCpf.length > 0 && b.patient_cpf.includes(normCpf);
            const bolMatch = (b.boleto_id || '').toLowerCase().includes(search.toLowerCase());
            if (!nameMatch && !cpfMatch && !bolMatch) return false;
          }
          return true;
        });

      return res.json({ billings: filtered, toleranceDays: settings.tolerance_days });
    }
  );

  router.post(
    '/billings/generate',
    requireAuth,
    requireRole('ADMINISTRADOR', 'FINANCEIRO'),
    (req: AuthenticatedRequest, res) => {
      const today = new Date().toISOString().slice(0, 10);
      const { month: curM, year: curY } = getCompetenceFromDate(today);
      const month = Math.min(12, Math.max(1, Number(req.body?.month) || curM));
      const year = Math.max(2020, Number(req.body?.year) || curY);

      const created = generateBillingsForCompetence(db, month, year, req.user!);
      runAutomatedBillingAndBlockingEngine(db, 'MANUAL_GENERATION');

      return res.json({
        created,
        competence: formatCompetence(month, year),
        message:
          created > 0
            ? `${created} mensalidade(s) gerada(s) para ${formatCompetence(month, year)}.`
            : `Todas as mensalidades de ${formatCompetence(month, year)} já estavam geradas.`,
      });
    }
  );

  router.patch(
    '/billings/:id/emit-boleto',
    requireAuth,
    requireRole('ADMINISTRADOR', 'FINANCEIRO'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      const b = db.prepare('SELECT * FROM billing WHERE id = ?').get(id) as any;
      if (!b) return res.status(404).json({ error: 'Mensalidade não encontrada.' });
      if (b.status === 'PAGO' || b.status === 'CANCELADO') {
        return res.status(400).json({ error: 'Não é possível emitir boleto para cobrança paga ou cancelada.' });
      }

      const boletoId =
        b.boleto_id ||
        `BOL-${b.competence_year}${String(b.competence_month).padStart(2, '0')}-${String(b.patient_id).padStart(4, '0')}`;
      const refCode = b.reference_code || `RC-${b.competence_year}${String(b.competence_month).padStart(2, '0')}-${b.patient_id}`;

      // Explicitly keeps unpaid status — EMITIDO is NOT PAGO
      db.prepare(`
        UPDATE billing SET status = 'EMITIDO', boleto_id = ?, reference_code = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(boletoId, refCode, id);

      logAudit(db, {
        action: 'EMITIR_BOLETO',
        entityType: 'BILLING',
        entityId: id,
        description: `Boleto ${boletoId} emitido para competência ${formatCompetence(b.competence_month, b.competence_year)} (aguardando pagamento).`,
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
      });

      const updated = db.prepare('SELECT * FROM billing WHERE id = ?').get(id);
      return res.json({ billing: updated });
    }
  );

  router.put(
    '/billings/:id',
    requireAuth,
    requireRole('ADMINISTRADOR', 'FINANCEIRO'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      const b = db.prepare('SELECT * FROM billing WHERE id = ?').get(id) as any;
      if (!b) return res.status(404).json({ error: 'Cobrança não encontrada.' });

      if (b.status === 'PAGO') {
        return res
          .status(400)
          .json({ error: 'Cobranças já quitadas não podem ter valor ou status alterados.' });
      }

      const { amount_cents, due_date, status, notes } = req.body ?? {};
      const nextStatus: BillingStatus =
        status === 'CANCELADO'
          ? 'CANCELADO'
          : status === 'EMITIDO'
          ? 'EMITIDO'
          : status === 'VENCIDO'
          ? 'VENCIDO'
          : status === 'PENDENTE'
          ? 'PENDENTE'
          : b.status;

      if (status === 'PAGO') {
        return res.status(400).json({
          error: 'Utilize o módulo de Registro de Pagamentos para confirmar a quitação desta mensalidade.',
        });
      }

      const nextAmount = Number(amount_cents) > 0 ? Number(amount_cents) : b.amount_cents;
      const nextDueDate = typeof due_date === 'string' && due_date.length === 10 ? due_date : b.due_date;

      db.prepare(`
        UPDATE billing
        SET amount_cents = ?, due_date = ?, status = ?, notes = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(nextAmount, nextDueDate, nextStatus, notes ?? b.notes, id);

      logAudit(db, {
        action: nextStatus === 'CANCELADO' ? 'CANCELAR_COBRANCA' : 'EDITAR_COBRANCA',
        entityType: 'BILLING',
        entityId: id,
        description: `Cobrança #${id} (${formatCompetence(b.competence_month, b.competence_year)}) atualizada.`,
        details: { previous: b, next: { amount_cents: nextAmount, due_date: nextDueDate, status: nextStatus } },
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
      });

      syncSinglePatientBlockStatus(db, b.patient_id, req.user!);
      const updated = db.prepare('SELECT * FROM billing WHERE id = ?').get(id);
      return res.json({ billing: updated });
    }
  );

  // ==================== PAYMENTS (PAGAMENTOS) ====================
  router.get(
    '/payments',
    requireAuth,
    requireRole('ADMINISTRADOR', 'FINANCEIRO'),
    (req, res) => {
      const patientId = req.query.patientId ? Number(req.query.patientId) : null;
      const method = typeof req.query.method === 'string' ? req.query.method : 'ALL';
      const month = req.query.month ? Number(req.query.month) : null;
      const year = req.query.year ? Number(req.query.year) : null;

      const rows = db
        .prepare(`
          SELECT py.*, p.full_name as patient_name, p.cpf as patient_cpf, b.due_date, b.boleto_id
          FROM payments py
          JOIN patients p ON p.id = py.patient_id
          JOIN billing b ON b.id = py.billing_id
          ORDER BY py.payment_date DESC, py.id DESC
        `)
        .all() as Array<any>;

      const filtered = rows.filter((r) => {
        if (patientId && r.patient_id !== patientId) return false;
        if (method !== 'ALL' && r.payment_method !== method) return false;
        if (month && r.competence_month !== month) return false;
        if (year && r.competence_year !== year) return false;
        return true;
      });

      return res.json({ payments: filtered });
    }
  );

  router.post(
    '/payments',
    requireAuth,
    requireRole('ADMINISTRADOR', 'FINANCEIRO'),
    (req: AuthenticatedRequest, res) => {
      const body = req.body ?? {};
      const billingId = Number(body.billing_id);
      const paymentMethod = String(body.payment_method || '');
      const paymentDate = String(body.payment_date || new Date().toISOString().slice(0, 10));
      const amountCents = Number(body.amount_cents);

      if (!billingId || !VALID_PAYMENT_METHODS.includes(paymentMethod as any)) {
        return res.status(400).json({ error: 'Selecione uma cobrança e uma forma de pagamento válida.' });
      }

      const billing = db.prepare('SELECT * FROM billing WHERE id = ?').get(billingId) as any;
      if (!billing) return res.status(404).json({ error: 'Mensalidade não encontrada.' });

      if (billing.status === 'CANCELADO') {
        return res.status(400).json({ error: 'Não é possível registrar pagamento para cobrança cancelada.' });
      }

      const existingPayment = db
        .prepare('SELECT id FROM payments WHERE billing_id = ?')
        .get(billingId);
      if (billing.status === 'PAGO' || existingPayment) {
        return res.status(409).json({
          error: 'Pagamento duplicado bloqueado: esta mensalidade já possui pagamento confirmado.',
        });
      }

      const finalAmount = amountCents > 0 ? amountCents : billing.amount_cents;
      const nowIso = new Date().toISOString();

      let paymentId = 0;
      const tx = db.transaction(() => {
        const payInfo = db
          .prepare(`
            INSERT INTO payments (
              billing_id, patient_id, competence_month, competence_year,
              amount_cents, payment_date, payment_method, transaction_id,
              receipt_data, receipt_filename, responsible_user_id, responsible_user_name, notes, is_demo
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
          `)
          .run(
            billingId,
            billing.patient_id,
            billing.competence_month,
            billing.competence_year,
            finalAmount,
            paymentDate,
            paymentMethod,
            body.transaction_id ? String(body.transaction_id).trim() : null,
            body.receipt_data ? String(body.receipt_data) : null,
            body.receipt_filename ? String(body.receipt_filename) : null,
            req.user!.id,
            req.user!.name,
            body.notes ? String(body.notes).trim() : null
          );
        paymentId = Number(payInfo.lastInsertRowid);

        db.prepare(`
          UPDATE billing
          SET status = 'PAGO', paid_at = ?, payment_method = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(`${paymentDate}T${nowIso.slice(11)}`, paymentMethod, billingId);

        logAudit(db, {
          action: 'REGISTRAR_PAGAMENTO',
          entityType: 'PAYMENT',
          entityId: paymentId,
          description: `Pagamento confirmado (${paymentMethod}) da competência ${formatCompetence(billing.competence_month, billing.competence_year)} para titular #${billing.patient_id}.`,
          details: { billingId, amountCents: finalAmount, paymentDate, paymentMethod },
          userId: req.user!.id,
          userName: req.user!.name,
          userRole: req.user!.role,
        });
      });

      tx();

      // Immediately re-evaluate and unlock titular + dependents if regularized
      const evaluation = syncSinglePatientBlockStatus(db, billing.patient_id, req.user!);

      const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(paymentId);
      return res.status(201).json({ payment, evaluation });
    }
  );

  // ==================== RECEPTION CPF LOOKUP & X-RAY USAGE ====================
  router.post('/reception/lookup-cpf', requireAuth, (req: AuthenticatedRequest, res) => {
    const rawCpf = String(req.body?.cpf || '');
    const cpf = normalizeCpf(rawCpf);

    if (cpf.length !== 11) {
      return res.status(400).json({ error: 'Informe um CPF completo com 11 dígitos.' });
    }

    const nowIso = new Date().toISOString();
    const today = nowIso.slice(0, 10);

    const titular = db.prepare('SELECT * FROM patients WHERE cpf = ?').get(cpf) as any;

    if (titular) {
      const { evaluation, settings } = evaluatePatientOrDependentOnServer(db, {
        personType: 'TITULAR',
        personStatus: titular.status,
        titularId: titular.id,
        titularStatus: titular.status,
        referenceDate: today,
      });

      const qRes = db
        .prepare(`
          INSERT INTO cpf_queries (
            queried_cpf, person_type, person_id, person_name, titular_name,
            queried_at, result_code, block_reason, tolerance_days_remaining,
            responsible_user_id, responsible_user_name, resulted_in_usage
          ) VALUES (?, 'TITULAR', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
        `)
        .run(
          cpf,
          titular.id,
          titular.full_name,
          titular.full_name,
          nowIso,
          evaluation.resultCode,
          evaluation.blockReason,
          evaluation.toleranceDaysRemaining,
          req.user!.id,
          req.user!.name
        );

      logAudit(db, {
        action: 'CONSULTA_CPF',
        entityType: 'CPF_QUERY',
        entityId: Number(qRes.lastInsertRowid),
        description: `Consulta de autorização CPF ${cpf} (${titular.full_name}): ${evaluation.resultCode}.`,
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
      });

      const dependentsCount = (
        db
          .prepare("SELECT COUNT(*) as c FROM dependents WHERE titular_id = ? AND status = 'ATIVO'")
          .get(titular.id) as { c: number }
      ).c;

      return res.json({
        found: true,
        queryId: Number(qRes.lastInsertRowid),
        personType: 'TITULAR',
        personId: titular.id,
        fullName: titular.full_name,
        cpf: titular.cpf,
        birthDate: titular.birth_date,
        personStatus: titular.status,
        titularId: titular.id,
        titularName: titular.full_name,
        titularStatus: titular.status,
        activeDependentsCount: dependentsCount,
        toleranceConfigDays: settings.tolerance_days,
        evaluation,
      });
    }

    const dependent = db
      .prepare(`
        SELECT d.*, p.id as t_id, p.full_name as t_name, p.status as t_status, p.cpf as t_cpf
        FROM dependents d
        JOIN patients p ON p.id = d.titular_id
        WHERE d.cpf = ?
      `)
      .get(cpf) as any;

    if (dependent) {
      const { evaluation, settings } = evaluatePatientOrDependentOnServer(db, {
        personType: 'DEPENDENTE',
        personStatus: dependent.status,
        titularId: dependent.t_id,
        titularStatus: dependent.t_status,
        referenceDate: today,
      });

      const qRes = db
        .prepare(`
          INSERT INTO cpf_queries (
            queried_cpf, person_type, person_id, person_name, titular_name,
            queried_at, result_code, block_reason, tolerance_days_remaining,
            responsible_user_id, responsible_user_name, resulted_in_usage
          ) VALUES (?, 'DEPENDENTE', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
        `)
        .run(
          cpf,
          dependent.id,
          dependent.full_name,
          dependent.t_name,
          nowIso,
          evaluation.resultCode,
          evaluation.blockReason,
          evaluation.toleranceDaysRemaining,
          req.user!.id,
          req.user!.name
        );

      logAudit(db, {
        action: 'CONSULTA_CPF',
        entityType: 'CPF_QUERY',
        entityId: Number(qRes.lastInsertRowid),
        description: `Consulta de autorização CPF ${cpf} (Dependente ${dependent.full_name} / Titular ${dependent.t_name}): ${evaluation.resultCode}.`,
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
      });

      return res.json({
        found: true,
        queryId: Number(qRes.lastInsertRowid),
        personType: 'DEPENDENTE',
        personId: dependent.id,
        fullName: dependent.full_name,
        cpf: dependent.cpf,
        birthDate: dependent.birth_date,
        relationship: dependent.relationship,
        personStatus: dependent.status,
        titularId: dependent.t_id,
        titularName: dependent.t_name,
        titularCpf: dependent.t_cpf,
        titularStatus: dependent.t_status,
        toleranceConfigDays: settings.tolerance_days,
        evaluation,
      });
    }

    // Not found
    const qRes = db
      .prepare(`
        INSERT INTO cpf_queries (
          queried_cpf, person_type, person_id, person_name, titular_name,
          queried_at, result_code, block_reason, tolerance_days_remaining,
          responsible_user_id, responsible_user_name, resulted_in_usage
        ) VALUES (?, NULL, NULL, NULL, NULL, ?, 'NAO_ENCONTRADO', 'CPF não cadastrado no sistema.', NULL, ?, ?, 0)
      `)
      .run(cpf, nowIso, req.user!.id, req.user!.name);

    logAudit(db, {
      action: 'CONSULTA_CPF_NAO_ENCONTRADO',
      entityType: 'CPF_QUERY',
      entityId: Number(qRes.lastInsertRowid),
      description: `Consulta para CPF ${cpf}: Paciente não encontrado.`,
      userId: req.user!.id,
      userName: req.user!.name,
      userRole: req.user!.role,
    });

    return res.json({
      found: false,
      queryId: Number(qRes.lastInsertRowid),
      cpf,
      evaluation: {
        authorized: false,
        resultCode: 'NAO_ENCONTRADO',
        badgeColor: 'gray',
        headline: 'CPF NÃO ENCONTRADO',
        message: 'Paciente não encontrado. Verifique o CPF informado.',
        blockReason: 'CPF não localizado na base de titulares ou dependentes.',
        daysOverdue: 0,
        toleranceDaysRemaining: null,
        blockDate: null,
        relevantBilling: null,
        overdueBlockingBillings: [],
      },
    });
  });

  router.post('/reception/register-usage', requireAuth, (req: AuthenticatedRequest, res) => {
    const { personType, personId, queryId, notes } = req.body ?? {};
    if ((personType !== 'TITULAR' && personType !== 'DEPENDENTE') || !Number(personId)) {
      return res.status(400).json({ error: 'Identificação inválida do paciente.' });
    }

    const nowIso = new Date().toISOString();
    const today = nowIso.slice(0, 10);
    const { month: curM, year: curY } = getCompetenceFromDate(today);

    let personName = '';
    let personCpf = '';
    let personStatus: PersonStatus = 'INATIVO';
    let titularId = 0;
    let titularName = '';
    let titularStatus: PersonStatus = 'INATIVO';

    if (personType === 'TITULAR') {
      const pat = db.prepare('SELECT * FROM patients WHERE id = ?').get(Number(personId)) as any;
      if (!pat) return res.status(404).json({ error: 'Paciente titular não encontrado.' });
      personName = pat.full_name;
      personCpf = pat.cpf;
      personStatus = pat.status;
      titularId = pat.id;
      titularName = pat.full_name;
      titularStatus = pat.status;
    } else {
      const dep = db
        .prepare(
          'SELECT d.*, p.id as t_id, p.full_name as t_name, p.status as t_status FROM dependents d JOIN patients p ON p.id = d.titular_id WHERE d.id = ?'
        )
        .get(Number(personId)) as any;
      if (!dep) return res.status(404).json({ error: 'Dependente não encontrado.' });
      personName = dep.full_name;
      personCpf = dep.cpf;
      personStatus = dep.status;
      titularId = dep.t_id;
      titularName = dep.t_name;
      titularStatus = dep.t_status;
    }

    // Re-validate authorization strictly on backend before recording usage
    const { evaluation } = evaluatePatientOrDependentOnServer(db, {
      personType,
      personStatus,
      titularId,
      titularStatus,
      referenceDate: today,
    });

    if (!evaluation.authorized) {
      logAudit(db, {
        action: 'TENTATIVA_UTILIZACAO_BLOQUEADA',
        entityType: 'XRAY_USAGE',
        entityId: Number(personId),
        description: `Tentativa bloqueada de uso do Raio-X para ${personName} (${evaluation.resultCode}).`,
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
      });

      return res.status(403).json({
        error: `Operação bloqueada: ${evaluation.message}`,
        evaluation,
      });
    }

    const compMonth = evaluation.relevantBilling?.competenceMonth ?? curM;
    const compYear = evaluation.relevantBilling?.competenceYear ?? curY;

    let usageId = 0;
    const tx = db.transaction(() => {
      const info = db
        .prepare(`
          INSERT INTO xray_usage (
            person_type, person_id, patient_id, person_name, person_cpf, titular_name,
            used_at, competence_month, competence_year, responsible_user_id,
            responsible_user_name, authorization_status, notes, is_demo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
        `)
        .run(
          personType,
          Number(personId),
          titularId,
          personName,
          personCpf,
          titularName,
          nowIso,
          compMonth,
          compYear,
          req.user!.id,
          req.user!.name,
          evaluation.resultCode,
          notes ? String(notes).trim() : null
        );
      usageId = Number(info.lastInsertRowid);

      if (Number(queryId)) {
        db.prepare(
          'UPDATE cpf_queries SET resulted_in_usage = 1, usage_id = ? WHERE id = ?'
        ).run(usageId, Number(queryId));
      }

      logAudit(db, {
        action: 'REGISTRAR_UTILIZACAO_RAIOX',
        entityType: 'XRAY_USAGE',
        entityId: usageId,
        description: `Utilização de Raio-X registrada para ${personName} (${personType}) — competência ${formatCompetence(compMonth, compYear)}.`,
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
      });
    });

    tx();

    const usage = db.prepare('SELECT * FROM xray_usage WHERE id = ?').get(usageId);
    return res.status(201).json({ usage });
  });

  router.get('/xray-usage', requireAuth, (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : '';
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : '';

    const rows = db
      .prepare('SELECT * FROM xray_usage ORDER BY used_at DESC, id DESC')
      .all() as Array<any>;

    const normCpf = normalizeCpf(search);
    const filtered = rows.filter((r) => {
      const d = String(r.used_at).slice(0, 10);
      if (dateFrom && d < dateFrom) return false;
      if (dateTo && d > dateTo) return false;
      if (search) {
        const nameMatch =
          r.person_name.toLowerCase().includes(search.toLowerCase()) ||
          r.titular_name.toLowerCase().includes(search.toLowerCase());
        const cpfMatch = normCpf.length > 0 && r.person_cpf.includes(normCpf);
        if (!nameMatch && !cpfMatch) return false;
      }
      return true;
    });

    return res.json({ usages: filtered });
  });

  router.get('/cpf-queries', requireAuth, (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const resultCode = typeof req.query.result === 'string' ? req.query.result : 'ALL';
    const userFilter = typeof req.query.user === 'string' ? req.query.user.trim() : '';
    const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : '';
    const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : '';

    const rows = db
      .prepare('SELECT * FROM cpf_queries ORDER BY queried_at DESC, id DESC LIMIT 500')
      .all() as Array<any>;

    const normCpf = normalizeCpf(search);
    const filtered = rows.filter((r) => {
      const d = String(r.queried_at).slice(0, 10);
      if (dateFrom && d < dateFrom) return false;
      if (dateTo && d > dateTo) return false;
      if (resultCode !== 'ALL' && r.result_code !== resultCode) return false;
      if (
        userFilter &&
        !String(r.responsible_user_name || '').toLowerCase().includes(userFilter.toLowerCase())
      ) {
        return false;
      }
      if (search) {
        const nameMatch = String(r.person_name || '')
          .toLowerCase()
          .includes(search.toLowerCase());
        const cpfMatch = normCpf.length > 0 && String(r.queried_cpf).includes(normCpf);
        if (!nameMatch && !cpfMatch) return false;
      }
      return true;
    });

    return res.json({ queries: filtered });
  });

  // ==================== REPORTS ====================
  router.get(
    '/reports/summary',
    requireAuth,
    requireRole('ADMINISTRADOR', 'FINANCEIRO'),
    (req, res) => {
      const month = req.query.month ? Number(req.query.month) : null;
      const year = req.query.year ? Number(req.query.year) : null;
      const dateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom : '';
      const dateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo : '';
      const today = new Date().toISOString().slice(0, 10);

      const billings = db
        .prepare(`
          SELECT b.*, p.full_name as patient_name, p.cpf as patient_cpf
          FROM billing b
          JOIN patients p ON p.id = b.patient_id
          ORDER BY b.competence_year DESC, b.competence_month DESC, p.full_name ASC
        `)
        .all()
        .filter((b: any) => {
          if (month && b.competence_month !== month) return false;
          if (year && b.competence_year !== year) return false;
          if (dateFrom && b.due_date < dateFrom) return false;
          if (dateTo && b.due_date > dateTo) return false;
          return true;
        }) as Array<any>;

      const payments = db
        .prepare(`
          SELECT py.*, p.full_name as patient_name, p.cpf as patient_cpf
          FROM payments py
          JOIN patients p ON p.id = py.patient_id
          ORDER BY py.payment_date DESC
        `)
        .all()
        .filter((py: any) => {
          if (month && py.competence_month !== month) return false;
          if (year && py.competence_year !== year) return false;
          if (dateFrom && py.payment_date < dateFrom) return false;
          if (dateTo && py.payment_date > dateTo) return false;
          return true;
        }) as Array<any>;

      const usages = db
        .prepare('SELECT * FROM xray_usage ORDER BY used_at DESC')
        .all()
        .filter((u: any) => {
          const d = String(u.used_at).slice(0, 10);
          if (month && u.competence_month !== month) return false;
          if (year && u.competence_year !== year) return false;
          if (dateFrom && d < dateFrom) return false;
          if (dateTo && d > dateTo) return false;
          return true;
        }) as Array<any>;

      const deniedQueries = db
        .prepare(
          "SELECT * FROM cpf_queries WHERE result_code IN ('BLOQUEADO_TOLERANCIA_ENCERRADA', 'BLOQUEADO_TITULAR_INADIMPLENTE', 'CADASTRO_INATIVO') ORDER BY queried_at DESC"
        )
        .all()
        .filter((q: any) => {
          const d = String(q.queried_at).slice(0, 10);
          if (dateFrom && d < dateFrom) return false;
          if (dateTo && d > dateTo) return false;
          return true;
        });

      const patientsRaw = db.prepare('SELECT * FROM patients ORDER BY full_name ASC').all() as Array<any>;
      const patients = patientsRaw.map((p) => {
        const { evaluation } = evaluatePatientOrDependentOnServer(db, {
          personType: 'TITULAR',
          personStatus: p.status,
          titularId: p.id,
          titularStatus: p.status,
          referenceDate: today,
        });
        return {
          ...p,
          authorized: evaluation.authorized,
          resultCode: evaluation.resultCode,
        };
      });

      const dependentsCount = (db.prepare('SELECT COUNT(*) as c FROM dependents').get() as { c: number }).c;

      const revenueByMethodMap = new Map<string, { method: string; count: number; total_cents: number }>();
      for (const py of payments) {
        const cur = revenueByMethodMap.get(py.payment_method) || {
          method: py.payment_method,
          count: 0,
          total_cents: 0,
        };
        cur.count++;
        cur.total_cents += py.amount_cents;
        revenueByMethodMap.set(py.payment_method, cur);
      }

      const revenueByCompetenceMap = new Map<
        string,
        { competence: string; received_cents: number; pending_cents: number; overdue_cents: number }
      >();
      for (const b of billings) {
        const comp = formatCompetence(b.competence_month, b.competence_year);
        const cur = revenueByCompetenceMap.get(comp) || {
          competence: comp,
          received_cents: 0,
          pending_cents: 0,
          overdue_cents: 0,
        };
        if (b.status === 'PAGO') cur.received_cents += b.amount_cents;
        else if (b.status === 'VENCIDO' || (b.status !== 'CANCELADO' && b.due_date < today)) {
          cur.overdue_cents += b.amount_cents;
        } else if (b.status !== 'CANCELADO') {
          cur.pending_cents += b.amount_cents;
        }
        revenueByCompetenceMap.set(comp, cur);
      }

      return res.json({
        financial: {
          receivedCount: billings.filter((b) => b.status === 'PAGO').length,
          receivedCents: payments.reduce((acc, p) => acc + p.amount_cents, 0),
          pendingCount: billings.filter((b) => b.status === 'PENDENTE' || b.status === 'EMITIDO').length,
          pendingCents: billings
            .filter((b) => b.status === 'PENDENTE' || b.status === 'EMITIDO')
            .reduce((acc, b) => acc + b.amount_cents, 0),
          overdueCount: billings.filter((b) => b.status === 'VENCIDO').length,
          overdueCents: billings
            .filter((b) => b.status === 'VENCIDO')
            .reduce((acc, b) => acc + b.amount_cents, 0),
          revenueByMethod: Array.from(revenueByMethodMap.values()),
          revenueByCompetence: Array.from(revenueByCompetenceMap.values()),
          billings,
          payments,
        },
        patientsSummary: {
          totalPatients: patients.length,
          totalDependents: dependentsCount,
          active: patients.filter((p) => p.status === 'ATIVO').length,
          inactive: patients.filter((p) => p.status === 'INATIVO').length,
          authorized: patients.filter((p) => p.status === 'ATIVO' && p.authorized).length,
          blocked: patients.filter((p) => p.status === 'ATIVO' && !p.authorized).length,
          patients,
        },
        usageSummary: {
          totalUsages: usages.length,
          titularUsages: usages.filter((u) => u.person_type === 'TITULAR').length,
          dependentUsages: usages.filter((u) => u.person_type === 'DEPENDENTE').length,
          deniedQueriesCount: deniedQueries.length,
          usages,
          deniedQueries,
        },
      });
    }
  );

  // ==================== SETTINGS, AUDIT & ADMIN ====================
  router.get('/settings', requireAuth, (_req, res) => {
    const s = getSettings(db);
    return res.json({
      settings: {
        ...s,
        accepted_payment_methods: JSON.parse(s.accepted_payment_methods_json),
      },
    });
  });

  router.put(
    '/settings',
    requireAuth,
    requireRole('ADMINISTRADOR'),
    (req: AuthenticatedRequest, res) => {
      const body = req.body ?? {};
      const current = getSettings(db);

      const institutionName = String(body.institution_name || current.institution_name).trim();
      const defaultAmount = Math.max(100, Number(body.default_monthly_amount_cents) || current.default_monthly_amount_cents);
      const dueDay = Math.min(28, Math.max(1, Number(body.default_due_day) || current.default_due_day));
      const toleranceDays = Math.min(60, Math.max(0, Number(body.tolerance_days ?? current.tolerance_days)));
      const overduePolicy: OverduePolicy =
        body.overdue_policy === 'SOMENTE_VIGENTE'
          ? 'SOMENTE_VIGENTE'
          : 'EXIGIR_VENCIDAS_POS_TOLERANCIA';
      const allowToleranceUsage = body.allow_tolerance_usage === false || body.allow_tolerance_usage === 0 ? 0 : 1;
      const acceptedMethods = Array.isArray(body.accepted_payment_methods)
        ? body.accepted_payment_methods.filter((m: unknown) => VALID_PAYMENT_METHODS.includes(m as any))
        : JSON.parse(current.accepted_payment_methods_json);

      db.prepare(`
        UPDATE system_settings SET
          institution_name = ?,
          logo_url = ?,
          default_monthly_amount_cents = ?,
          default_due_day = ?,
          tolerance_days = ?,
          accepted_payment_methods_json = ?,
          overdue_policy = ?,
          allow_tolerance_usage = ?,
          updated_at = datetime('now')
        WHERE id = 1
      `).run(
        institutionName,
        body.logo_url !== undefined ? (body.logo_url ? String(body.logo_url) : null) : current.logo_url,
        defaultAmount,
        dueDay,
        toleranceDays,
        JSON.stringify(acceptedMethods.length > 0 ? acceptedMethods : VALID_PAYMENT_METHODS),
        overduePolicy,
        allowToleranceUsage
      );

      logAudit(db, {
        action: 'ATUALIZAR_CONFIGURACOES',
        entityType: 'SETTINGS',
        entityId: 1,
        description: `Configurações atualizadas (Tolerância: ${toleranceDays} dias, Vencimento padrão: dia ${dueDay}).`,
        userId: req.user!.id,
        userName: req.user!.name,
        userRole: req.user!.role,
      });

      runAutomatedBillingAndBlockingEngine(db, 'SETTINGS_CHANGED');
      const updated = getSettings(db);
      return res.json({
        settings: {
          ...updated,
          accepted_payment_methods: JSON.parse(updated.accepted_payment_methods_json),
        },
      });
    }
  );

  router.get('/audit-logs', requireAuth, requireRole('ADMINISTRADOR', 'FINANCEIRO'), (req, res) => {
    const action = typeof req.query.action === 'string' ? req.query.action : '';
    const rows = action
      ? db
          .prepare('SELECT * FROM audit_logs WHERE action = ? ORDER BY id DESC LIMIT 300')
          .all(action)
      : db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 300').all();
    return res.json({ logs: rows });
  });

  router.post(
    '/admin/run-automation',
    requireAuth,
    requireRole('ADMINISTRADOR'),
    (req: AuthenticatedRequest, res) => {
      const result = runAutomatedBillingAndBlockingEngine(db, `MANUAL:${req.user!.name}`);
      return res.json({ result });
    }
  );

  router.get('/admin/backup', requireAuth, requireRole('ADMINISTRADOR'), (req: AuthenticatedRequest, res) => {
    const backup = {
      exportedAt: new Date().toISOString(),
      exportedBy: req.user!.email,
      settings: db.prepare('SELECT * FROM system_settings').all(),
      patients: db.prepare('SELECT * FROM patients').all(),
      dependents: db.prepare('SELECT * FROM dependents').all(),
      subscriptions: db.prepare('SELECT * FROM subscriptions').all(),
      billing: db.prepare('SELECT * FROM billing').all(),
      payments: db.prepare('SELECT * FROM payments').all(),
      xray_usage: db.prepare('SELECT * FROM xray_usage').all(),
      cpf_queries: db.prepare('SELECT * FROM cpf_queries').all(),
      audit_logs: db.prepare('SELECT * FROM audit_logs').all(),
    };

    logAudit(db, {
      action: 'EXPORTAR_BACKUP',
      entityType: 'SYSTEM',
      description: `Backup completo do banco exportado por ${req.user!.name}.`,
      userId: req.user!.id,
      userName: req.user!.name,
      userRole: req.user!.role,
    });

    return res.json(backup);
  });

  router.post(
    '/admin/clear-demo',
    requireAuth,
    requireRole('ADMINISTRADOR'),
    (req: AuthenticatedRequest, res) => {
      const tx = db.transaction(() => {
        db.prepare('DELETE FROM cpf_queries WHERE is_demo = 1').run();
        db.prepare('DELETE FROM xray_usage WHERE is_demo = 1').run();
        db.prepare('DELETE FROM payments WHERE is_demo = 1').run();
        db.prepare('DELETE FROM billing WHERE is_demo = 1').run();
        db.prepare('DELETE FROM dependents WHERE is_demo = 1').run();
        db.prepare(
          'DELETE FROM subscriptions WHERE patient_id IN (SELECT id FROM patients WHERE is_demo = 1)'
        ).run();
        db.prepare('DELETE FROM patients WHERE is_demo = 1').run();

        logAudit(db, {
          action: 'LIMPAR_DADOS_DEMONSTRACAO',
          entityType: 'SYSTEM',
          description: `Registros marcados como demonstração removidos por ${req.user!.name}.`,
          userId: req.user!.id,
          userName: req.user!.name,
          userRole: req.user!.role,
        });
      });
      tx();
      return res.json({ ok: true, message: 'Dados de demonstração removidos com sucesso.' });
    }
  );

  return router;
}
