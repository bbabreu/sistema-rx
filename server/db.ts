import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { generateValidCpf } from '../src/domain/cpf';
import { addCalendarDays, buildDueDate, getCompetenceFromDate } from '../src/domain/rules';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'radiocontrol.db');

export function hashPasswordSync(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function createDatabase(): Database.Database {
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('ADMINISTRADOR', 'ATENDENTE', 'FINANCEIRO')),
      active INTEGER NOT NULL DEFAULT 1,
      reset_token TEXT,
      reset_expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS patients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      cpf TEXT NOT NULL UNIQUE,
      birth_date TEXT NOT NULL,
      gender TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT,
      cep TEXT,
      address TEXT,
      number TEXT,
      complement TEXT,
      neighborhood TEXT,
      city TEXT,
      state TEXT,
      status TEXT NOT NULL DEFAULT 'ATIVO' CHECK(status IN ('ATIVO', 'INATIVO')),
      blocked INTEGER NOT NULL DEFAULT 0,
      blocked_at TEXT,
      block_reason TEXT,
      unblocked_at TEXT,
      notes TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_patients_cpf ON patients(cpf);
    CREATE INDEX IF NOT EXISTS idx_patients_name ON patients(full_name);

    CREATE TABLE IF NOT EXISTS dependents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      titular_id INTEGER NOT NULL REFERENCES patients(id),
      full_name TEXT NOT NULL,
      cpf TEXT NOT NULL UNIQUE,
      birth_date TEXT NOT NULL,
      gender TEXT NOT NULL,
      relationship TEXT NOT NULL,
      phone TEXT,
      email TEXT,
      status TEXT NOT NULL DEFAULT 'ATIVO' CHECK(status IN ('ATIVO', 'INATIVO')),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_dependents_cpf ON dependents(cpf);
    CREATE INDEX IF NOT EXISTS idx_dependents_titular ON dependents(titular_id);

    CREATE TABLE IF NOT EXISTS subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL UNIQUE REFERENCES patients(id),
      monthly_amount_cents INTEGER NOT NULL,
      due_day INTEGER NOT NULL CHECK(due_day >= 1 AND due_day <= 28),
      auto_generate INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'ATIVA' CHECK(status IN ('ATIVA', 'SUSPENSA', 'CANCELADA')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS billing (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      competence_month INTEGER NOT NULL CHECK(competence_month >= 1 AND competence_month <= 12),
      competence_year INTEGER NOT NULL,
      amount_cents INTEGER NOT NULL,
      due_date TEXT NOT NULL,
      paid_at TEXT,
      status TEXT NOT NULL DEFAULT 'PENDENTE' CHECK(status IN ('PENDENTE', 'EMITIDO', 'PAGO', 'VENCIDO', 'CANCELADO')),
      payment_method TEXT,
      boleto_id TEXT,
      reference_code TEXT,
      notes TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(patient_id, competence_month, competence_year)
    );

    CREATE INDEX IF NOT EXISTS idx_billing_patient ON billing(patient_id);
    CREATE INDEX IF NOT EXISTS idx_billing_comp ON billing(competence_year, competence_month);
    CREATE INDEX IF NOT EXISTS idx_billing_status ON billing(status);

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      billing_id INTEGER NOT NULL UNIQUE REFERENCES billing(id),
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      competence_month INTEGER NOT NULL,
      competence_year INTEGER NOT NULL,
      amount_cents INTEGER NOT NULL,
      payment_date TEXT NOT NULL,
      payment_method TEXT NOT NULL CHECK(payment_method IN ('PIX', 'DINHEIRO', 'CARTAO_CREDITO', 'CARTAO_DEBITO', 'BOLETO', 'OUTROS')),
      transaction_id TEXT,
      receipt_data TEXT,
      receipt_filename TEXT,
      responsible_user_id INTEGER REFERENCES users(id),
      responsible_user_name TEXT NOT NULL,
      notes TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_payments_patient ON payments(patient_id);
    CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date);

    CREATE TABLE IF NOT EXISTS xray_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person_type TEXT NOT NULL CHECK(person_type IN ('TITULAR', 'DEPENDENTE')),
      person_id INTEGER NOT NULL,
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      person_name TEXT NOT NULL,
      person_cpf TEXT NOT NULL,
      titular_name TEXT NOT NULL,
      used_at TEXT NOT NULL,
      competence_month INTEGER NOT NULL,
      competence_year INTEGER NOT NULL,
      responsible_user_id INTEGER REFERENCES users(id),
      responsible_user_name TEXT NOT NULL,
      authorization_status TEXT NOT NULL,
      notes TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_xray_patient ON xray_usage(patient_id);
    CREATE INDEX IF NOT EXISTS idx_xray_used_at ON xray_usage(used_at);

    CREATE TABLE IF NOT EXISTS cpf_queries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      queried_cpf TEXT NOT NULL,
      person_type TEXT,
      person_id INTEGER,
      person_name TEXT,
      titular_name TEXT,
      queried_at TEXT NOT NULL,
      result_code TEXT NOT NULL,
      block_reason TEXT,
      tolerance_days_remaining INTEGER,
      responsible_user_id INTEGER REFERENCES users(id),
      responsible_user_name TEXT NOT NULL,
      resulted_in_usage INTEGER NOT NULL DEFAULT 0,
      usage_id INTEGER REFERENCES xray_usage(id),
      is_demo INTEGER NOT NULL DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_queries_cpf ON cpf_queries(queried_cpf);
    CREATE INDEX IF NOT EXISTS idx_queries_at ON cpf_queries(queried_at);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      description TEXT NOT NULL,
      details_json TEXT,
      user_id INTEGER,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);

    CREATE TABLE IF NOT EXISTS system_settings (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      institution_name TEXT NOT NULL,
      logo_url TEXT,
      default_monthly_amount_cents INTEGER NOT NULL,
      default_due_day INTEGER NOT NULL CHECK(default_due_day >= 1 AND default_due_day <= 28),
      tolerance_days INTEGER NOT NULL CHECK(tolerance_days >= 0 AND tolerance_days <= 60),
      accepted_payment_methods_json TEXT NOT NULL,
      overdue_policy TEXT NOT NULL DEFAULT 'EXIGIR_VENCIDAS_POS_TOLERANCIA',
      allow_tolerance_usage INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  seedInitialData(db);
  return db;
}

function seedInitialData(db: Database.Database) {
  const settingsExists = db.prepare('SELECT id FROM system_settings WHERE id = 1').get();
  if (!settingsExists) {
    db.prepare(`
      INSERT INTO system_settings (
        id, institution_name, logo_url, default_monthly_amount_cents,
        default_due_day, tolerance_days, accepted_payment_methods_json,
        overdue_policy, allow_tolerance_usage
      ) VALUES (
        1, ?, NULL, 15000, 10, 10, ?, 'EXIGIR_VENCIDAS_POS_TOLERANCIA', 1
      )
    `).run(
      'Clínica Radiológica São Lucas',
      JSON.stringify(['PIX', 'DINHEIRO', 'CARTAO_CREDITO', 'CARTAO_DEBITO', 'BOLETO', 'OUTROS'])
    );
  }

  const userCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  if (userCount === 0) {
    const insertUser = db.prepare(`
      INSERT INTO users (name, email, password_hash, role, active)
      VALUES (?, ?, ?, ?, 1)
    `);
    insertUser.run('Dr. Carlos Eduardo Silva', 'admin@radiocontrol.com.br', hashPasswordSync('Admin@2026'), 'ADMINISTRADOR');
    insertUser.run('Mariana Costa (Recepção)', 'recepcao@radiocontrol.com.br', hashPasswordSync('Recepcao@2026'), 'ATENDENTE');
    insertUser.run('Roberto Almeida (Financeiro)', 'financeiro@radiocontrol.com.br', hashPasswordSync('Financeiro@2026'), 'FINANCEIRO');
  }

  const patientCount = (db.prepare('SELECT COUNT(*) as c FROM patients').get() as { c: number }).c;
  if (patientCount === 0) {
    seedDemoDataset(db);
  }
}

function shiftMonth(year: number, month: number, deltaMonths: number): { year: number; month: number } {
  const d = new Date(Date.UTC(year, month - 1 + deltaMonths, 1));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 };
}

function seedDemoDataset(db: Database.Database) {
  const today = new Date().toISOString().slice(0, 10);
  const { month: curM, year: curY } = getCompetenceFromDate(today);

  const insertPatient = db.prepare(`
    INSERT INTO patients (
      full_name, cpf, birth_date, gender, phone, email, cep, address, number,
      complement, neighborhood, city, state, status, blocked, blocked_at, block_reason,
      notes, is_demo, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);

  const insertSub = db.prepare(`
    INSERT INTO subscriptions (patient_id, monthly_amount_cents, due_day, auto_generate, status)
    VALUES (?, ?, ?, 1, ?)
  `);

  const insertDep = db.prepare(`
    INSERT INTO dependents (
      titular_id, full_name, cpf, birth_date, gender, relationship, phone, email, status, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  const insertBilling = db.prepare(`
    INSERT INTO billing (
      patient_id, competence_month, competence_year, amount_cents, due_date,
      paid_at, status, payment_method, boleto_id, reference_code, notes, is_demo, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);

  const insertPayment = db.prepare(`
    INSERT INTO payments (
      billing_id, patient_id, competence_month, competence_year, amount_cents,
      payment_date, payment_method, transaction_id, responsible_user_id, responsible_user_name,
      notes, is_demo, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 3, 'Roberto Almeida (Financeiro)', ?, 1, ?)
  `);

  const insertUsage = db.prepare(`
    INSERT INTO xray_usage (
      person_type, person_id, patient_id, person_name, person_cpf, titular_name,
      used_at, competence_month, competence_year, responsible_user_id,
      responsible_user_name, authorization_status, notes, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 2, 'Mariana Costa (Recepção)', ?, ?, 1)
  `);

  const insertQuery = db.prepare(`
    INSERT INTO cpf_queries (
      queried_cpf, person_type, person_id, person_name, titular_name,
      queried_at, result_code, block_reason, tolerance_days_remaining,
      responsible_user_id, responsible_user_name, resulted_in_usage, usage_id, is_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 2, 'Mariana Costa (Recepção)', ?, ?, 1)
  `);

  const demoSpecs = [
    {
      name: '[Exemplo] Ana Paula Ferreira',
      cpf: generateValidCpf(11001),
      birth: '1984-03-14',
      gender: 'Feminino',
      phone: '(11) 98765-4321',
      email: 'ana.ferreira@exemplo.com',
      city: 'São Paulo',
      state: 'SP',
      status: 'ATIVO' as const,
      scenario: 'PAID' as const,
      createdMonthsAgo: 5,
      dependents: [
        { name: '[Exemplo] Lucas Ferreira', cpf: generateValidCpf(21001), birth: '2012-07-20', gender: 'Masculino', rel: 'Filho(a)' },
        { name: '[Exemplo] Beatriz Ferreira', cpf: generateValidCpf(21002), birth: '2016-11-03', gender: 'Feminino', rel: 'Filho(a)' },
      ],
    },
    {
      name: '[Exemplo] Marcos Vinícius Oliveira',
      cpf: generateValidCpf(11002),
      birth: '1978-09-22',
      gender: 'Masculino',
      phone: '(11) 97654-1122',
      email: 'marcos.oliveira@exemplo.com',
      city: 'Campinas',
      state: 'SP',
      status: 'ATIVO' as const,
      scenario: 'TOLERANCE' as const,
      createdMonthsAgo: 4,
      dependents: [
        { name: '[Exemplo] Juliana Oliveira', cpf: generateValidCpf(21003), birth: '1981-01-15', gender: 'Feminino', rel: 'Cônjuge' },
      ],
    },
    {
      name: '[Exemplo] Cláudia Regina Santos',
      cpf: generateValidCpf(11003),
      birth: '1990-06-05',
      gender: 'Feminino',
      phone: '(11) 96543-8899',
      email: 'claudia.santos@exemplo.com',
      city: 'Guarulhos',
      state: 'SP',
      status: 'ATIVO' as const,
      scenario: 'BLOCKED' as const,
      createdMonthsAgo: 5,
      dependents: [
        { name: '[Exemplo] Pedro Henrique Santos', cpf: generateValidCpf(21004), birth: '2014-04-12', gender: 'Masculino', rel: 'Filho(a)' },
      ],
    },
    {
      name: '[Exemplo] Ricardo Mendes Costa',
      cpf: generateValidCpf(11004),
      birth: '1965-12-01',
      gender: 'Masculino',
      phone: '(11) 95432-3344',
      email: 'ricardo.costa@exemplo.com',
      city: 'Santos',
      state: 'SP',
      status: 'ATIVO' as const,
      scenario: 'PAID' as const,
      createdMonthsAgo: 3,
      dependents: [],
    },
    {
      name: '[Exemplo] Patrícia Lima Nogueira',
      cpf: generateValidCpf(11005),
      birth: '1988-08-19',
      gender: 'Feminino',
      phone: '(11) 94321-7766',
      email: 'patricia.nogueira@exemplo.com',
      city: 'São Paulo',
      state: 'SP',
      status: 'INATIVO' as const,
      scenario: 'INACTIVE' as const,
      createdMonthsAgo: 4,
      dependents: [],
    },
  ];

  const methods = ['PIX', 'CARTAO_CREDITO', 'BOLETO', 'CARTAO_DEBITO', 'DINHEIRO'];

  const tx = db.transaction(() => {
    demoSpecs.forEach((spec, idx) => {
      const createdShift = shiftMonth(curY, curM, -spec.createdMonthsAgo);
      const createdAt = `${createdShift.year}-${String(createdShift.month).padStart(2, '0')}-05T09:00:00Z`;
      const isBlocked = spec.scenario === 'BLOCKED' ? 1 : 0;
      const blockedAt = isBlocked ? `${today}T00:05:00Z` : null;
      const blockReason = isBlocked ? 'Mensalidade vencida há mais de 10 dias corridos.' : null;

      const patInfo = insertPatient.run(
        spec.name,
        spec.cpf,
        spec.birth,
        spec.gender,
        spec.phone,
        spec.email,
        '01310-100',
        'Av. Paulista',
        String(100 + idx * 50),
        'Apto 42',
        'Bela Vista',
        spec.city,
        spec.state,
        spec.status,
        isBlocked,
        blockedAt,
        blockReason,
        'Cadastro de demonstração para validação das regras de negócio.',
        createdAt
      );
      const patientId = Number(patInfo.lastInsertRowid);

      insertSub.run(patientId, 15000, 10, spec.status === 'ATIVO' ? 'ATIVA' : 'CANCELADA');

      const depIds: Array<{ id: number; name: string; cpf: string }> = [];
      for (const d of spec.dependents) {
        const dRes = insertDep.run(
          patientId,
          d.name,
          d.cpf,
          d.birth,
          d.gender,
          d.rel,
          spec.phone,
          null,
          spec.status
        );
        depIds.push({ id: Number(dRes.lastInsertRowid), name: d.name, cpf: d.cpf });
      }

      // Generate historical months (-4 .. 0)
      for (let delta = -spec.createdMonthsAgo; delta <= 0; delta++) {
        const comp = shiftMonth(curY, curM, delta);
        let dueDate = buildDueDate(comp.year, comp.month, 10);

        // Adjust current month due date specifically for deterministic tolerance & block scenarios
        if (delta === 0 && spec.scenario === 'TOLERANCE') {
          dueDate = addCalendarDays(today, -5); // 5 days overdue -> 5 days remaining!
        } else if (delta === 0 && spec.scenario === 'BLOCKED') {
          dueDate = addCalendarDays(today, -15); // 15 days overdue -> blocked!
        }

        const isCurrent = delta === 0;
        const shouldBePaid =
          spec.scenario === 'PAID' ||
          (!isCurrent && spec.scenario !== 'INACTIVE') ||
          (delta < -1 && spec.scenario === 'INACTIVE');

        const status = shouldBePaid
          ? 'PAGO'
          : spec.scenario === 'INACTIVE'
          ? 'CANCELADO'
          : 'VENCIDO';

        const method = shouldBePaid ? methods[(idx + Math.abs(delta)) % methods.length] : null;
        const paidAt = shouldBePaid ? `${addCalendarDays(dueDate, -2)}T14:30:00Z` : null;
        const boletoId = `BOL-${comp.year}${String(comp.month).padStart(2, '0')}-${String(patientId).padStart(4, '0')}`;
        const refCode = `RC-${comp.year}${String(comp.month).padStart(2, '0')}-${patientId}`;

        const bRes = insertBilling.run(
          patientId,
          comp.month,
          comp.year,
          15000,
          dueDate,
          paidAt,
          status,
          method,
          boletoId,
          refCode,
          'Mensalidade de exemplo',
          `${comp.year}-${String(comp.month).padStart(2, '0')}-01T08:00:00Z`
        );
        const billingId = Number(bRes.lastInsertRowid);

        if (shouldBePaid && method && paidAt) {
          insertPayment.run(
            billingId,
            patientId,
            comp.month,
            comp.year,
            15000,
            paidAt.slice(0, 10),
            method,
            `TXN-${comp.year}${comp.month}-${patientId}`,
            'Pagamento de demonstração confirmado',
            paidAt
          );
        }

        // Seed some X-Ray usages & CPF queries across recent months
        if (shouldBePaid && delta >= -3) {
          const usedAt = `${comp.year}-${String(comp.month).padStart(2, '0')}-15T10:15:00Z`;
          const uRes = insertUsage.run(
            'TITULAR',
            patientId,
            patientId,
            spec.name,
            spec.cpf,
            spec.name,
            usedAt,
            comp.month,
            comp.year,
            'AUTORIZADO_PAGO',
            'Exame de Raio-X tórax PA/Perfil (Exemplo)'
          );
          insertQuery.run(
            spec.cpf,
            'TITULAR',
            patientId,
            spec.name,
            spec.name,
            usedAt,
            'AUTORIZADO_PAGO',
            null,
            null,
            1,
            Number(uRes.lastInsertRowid)
          );

          if (depIds.length > 0 && delta === -1) {
            const dep = depIds[0];
            const depUsedAt = `${comp.year}-${String(comp.month).padStart(2, '0')}-18T15:40:00Z`;
            const duRes = insertUsage.run(
              'DEPENDENTE',
              dep.id,
              patientId,
              dep.name,
              dep.cpf,
              spec.name,
              depUsedAt,
              comp.month,
              comp.year,
              'AUTORIZADO_PAGO',
              'Exame ortopédico (Exemplo)'
            );
            insertQuery.run(
              dep.cpf,
              'DEPENDENTE',
              dep.id,
              dep.name,
              spec.name,
              depUsedAt,
              'AUTORIZADO_PAGO',
              null,
              null,
              1,
              Number(duRes.lastInsertRowid)
            );
          }
        }
      }
    });

    db.prepare(`
      INSERT INTO audit_logs (action, entity_type, entity_id, description, user_id, user_name, user_role)
      VALUES ('SISTEMA_INICIALIZADO', 'SYSTEM', '1', 'Banco de dados inicializado com dados de demonstração rotulados.', 1, 'Sistema', 'ADMINISTRADOR')
    `).run();
  });

  tx();
}
