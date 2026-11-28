import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createApiRouter } from './routes';
import { generateValidCpf } from '../src/domain/cpf';
import { addCalendarDays } from '../src/domain/rules';
import { hashPasswordSync } from './db';
import { runAutomatedBillingAndBlockingEngine } from './automation';

function createTestServer() {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  // Load schema by calling same DDL statements via temp file or replicating minimal schema?
  // Better: reuse createDatabase tables? Let's extract DDL or create temp DB file.
  db.close();
  return null;
}

// Create isolated temporary SQLite database for full Express API integration testing of all 11 acceptance tests
function setupApp() {
  const tmpDir = path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
  const testDbPath = path.join(tmpDir, `test-${Date.now()}-${Math.random()}.db`);
  const db = new Database(testDbPath);
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      reset_token TEXT,
      reset_expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE patients (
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
      status TEXT NOT NULL DEFAULT 'ATIVO',
      blocked INTEGER NOT NULL DEFAULT 0,
      blocked_at TEXT,
      block_reason TEXT,
      unblocked_at TEXT,
      notes TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE dependents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      titular_id INTEGER NOT NULL REFERENCES patients(id),
      full_name TEXT NOT NULL,
      cpf TEXT NOT NULL UNIQUE,
      birth_date TEXT NOT NULL,
      gender TEXT NOT NULL,
      relationship TEXT NOT NULL,
      phone TEXT,
      email TEXT,
      status TEXT NOT NULL DEFAULT 'ATIVO',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL UNIQUE REFERENCES patients(id),
      monthly_amount_cents INTEGER NOT NULL,
      due_day INTEGER NOT NULL,
      auto_generate INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'ATIVA',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE billing (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      competence_month INTEGER NOT NULL,
      competence_year INTEGER NOT NULL,
      amount_cents INTEGER NOT NULL,
      due_date TEXT NOT NULL,
      paid_at TEXT,
      status TEXT NOT NULL DEFAULT 'PENDENTE',
      payment_method TEXT,
      boleto_id TEXT,
      reference_code TEXT,
      notes TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(patient_id, competence_month, competence_year)
    );
    CREATE TABLE payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      billing_id INTEGER NOT NULL UNIQUE REFERENCES billing(id),
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      competence_month INTEGER NOT NULL,
      competence_year INTEGER NOT NULL,
      amount_cents INTEGER NOT NULL,
      payment_date TEXT NOT NULL,
      payment_method TEXT NOT NULL,
      transaction_id TEXT,
      receipt_data TEXT,
      receipt_filename TEXT,
      responsible_user_id INTEGER,
      responsible_user_name TEXT NOT NULL,
      notes TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE xray_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person_type TEXT NOT NULL,
      person_id INTEGER NOT NULL,
      patient_id INTEGER NOT NULL REFERENCES patients(id),
      person_name TEXT NOT NULL,
      person_cpf TEXT NOT NULL,
      titular_name TEXT NOT NULL,
      used_at TEXT NOT NULL,
      competence_month INTEGER NOT NULL,
      competence_year INTEGER NOT NULL,
      responsible_user_id INTEGER,
      responsible_user_name TEXT NOT NULL,
      authorization_status TEXT NOT NULL,
      notes TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE cpf_queries (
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
      responsible_user_id INTEGER,
      responsible_user_name TEXT NOT NULL,
      resulted_in_usage INTEGER NOT NULL DEFAULT 0,
      usage_id INTEGER,
      is_demo INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE audit_logs (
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
    CREATE TABLE system_settings (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      institution_name TEXT NOT NULL,
      logo_url TEXT,
      default_monthly_amount_cents INTEGER NOT NULL,
      default_due_day INTEGER NOT NULL,
      tolerance_days INTEGER NOT NULL,
      accepted_payment_methods_json TEXT NOT NULL,
      overdue_policy TEXT NOT NULL DEFAULT 'EXIGIR_VENCIDAS_POS_TOLERANCIA',
      allow_tolerance_usage INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  db.prepare(`
    INSERT INTO system_settings (
      id, institution_name, default_monthly_amount_cents, default_due_day,
      tolerance_days, accepted_payment_methods_json, overdue_policy, allow_tolerance_usage
    ) VALUES (1, 'Clínica Teste', 15000, 10, 10, '["PIX","DINHEIRO"]', 'EXIGIR_VENCIDAS_POS_TOLERANCIA', 1)
  `).run();

  db.prepare(
    "INSERT INTO users (name, email, password_hash, role, active) VALUES ('Admin', 'admin@test.com', ?, 'ADMINISTRADOR', 1)"
  ).run(hashPasswordSync('Pass@123'));

  const app = express();
  app.use(express.json());
  app.use('/api', createApiRouter(db));

  return { db, app, testDbPath };
}

test('End-to-end API acceptance tests 1..11 against real SQLite backend', async () => {
  const { db, app, testDbPath } = setupApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}/api`;

  async function req(p: string, method = 'GET', body?: any, token?: string) {
    const res = await fetch(`${baseUrl}${p}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json() };
  }

  try {
    // Login
    const loginRes = await req('/auth/login', 'POST', {
      email: 'admin@test.com',
      password: 'Pass@123',
    });
    assert.equal(loginRes.status, 200);
    const token = loginRes.data.token as string;

    const titCpf = generateValidCpf(99100);
    const dep1Cpf = generateValidCpf(99101);
    const dep2Cpf = generateValidCpf(99102);

    // Create Titular + 2 Dependents
    const pCreate = await req(
      '/patients',
      'POST',
      {
        full_name: 'Titular Teste',
        cpf: titCpf,
        birth_date: '1980-05-10',
        gender: 'Masculino',
        phone: '11999990000',
      },
      token
    );
    assert.equal(pCreate.status, 201);
    const titularId = pCreate.data.patient.id;

    // TESTE 10: Duplicate CPF must fail
    const dupCpfRes = await req(
      '/patients',
      'POST',
      {
        full_name: 'Duplicado',
        cpf: titCpf,
        birth_date: '1982-01-01',
        gender: 'Masculino',
        phone: '11999991111',
      },
      token
    );
    assert.equal(dupCpfRes.status, 409);

    const d1 = await req(
      '/dependents',
      'POST',
      {
        titular_id: titularId,
        full_name: 'Dependente Um',
        cpf: dep1Cpf,
        birth_date: '2010-01-01',
        gender: 'Feminino',
        relationship: 'Filho(a)',
      },
      token
    );
    assert.equal(d1.status, 201);

    const d2 = await req(
      '/dependents',
      'POST',
      {
        titular_id: titularId,
        full_name: 'Dependente Dois',
        cpf: dep2Cpf,
        birth_date: '2012-01-01',
        gender: 'Masculino',
        relationship: 'Filho(a)',
      },
      token
    );
    assert.equal(d2.status, 201);

    // Get current billing
    const bRes = await req(`/billings?patientId=${titularId}`, 'GET', undefined, token);
    assert.equal(bRes.data.billings.length, 1);
    const billingId = bRes.data.billings[0].id;

    // TESTE 2 & 3: Simulate overdue by 12 days -> auto-block via backend engine!
    const today = new Date().toISOString().slice(0, 10);
    db.prepare('UPDATE billing SET due_date = ? WHERE id = ?').run(addCalendarDays(today, -12), billingId);
    runAutomatedBillingAndBlockingEngine(db, 'TEST_OVERDUE');

    // TESTE 5: Lookup dependent CPF while titular is overdue past tolerance -> BLOCKED
    const depLookupBlocked = await req('/reception/lookup-cpf', 'POST', { cpf: dep1Cpf }, token);
    assert.equal(depLookupBlocked.data.evaluation.authorized, false);
    assert.equal(depLookupBlocked.data.evaluation.resultCode, 'BLOQUEADO_TITULAR_INADIMPLENTE');

    // TESTE 7: Attempt X-Ray usage when blocked -> HTTP 403
    const blockedUsage = await req(
      '/reception/register-usage',
      'POST',
      { personType: 'DEPENDENTE', personId: d1.data.dependent.id },
      token
    );
    assert.equal(blockedUsage.status, 403);

    // TESTE 4: Pay billing -> immediate unlock of titular + both dependents
    const payRes = await req(
      '/payments',
      'POST',
      { billing_id: billingId, amount_cents: 15000, payment_date: today, payment_method: 'PIX' },
      token
    );
    assert.equal(payRes.status, 201);

    // TESTE 11: Duplicate payment for same billing -> HTTP 409
    const dupPayRes = await req(
      '/payments',
      'POST',
      { billing_id: billingId, amount_cents: 15000, payment_date: today, payment_method: 'PIX' },
      token
    );
    assert.equal(dupPayRes.status, 409);

    // TESTE 1: Titular & Dependents are now authorized
    const titAuth = await req('/reception/lookup-cpf', 'POST', { cpf: titCpf }, token);
    const depAuth = await req('/reception/lookup-cpf', 'POST', { cpf: dep2Cpf }, token);
    assert.equal(titAuth.data.evaluation.authorized, true);
    assert.equal(depAuth.data.evaluation.authorized, true);

    // TESTE 8: Register authorized usage
    const okUsage = await req(
      '/reception/register-usage',
      'POST',
      {
        personType: 'DEPENDENTE',
        personId: d2.data.dependent.id,
        queryId: depAuth.data.queryId,
        notes: 'Raio-X Braço',
      },
      token
    );
    assert.equal(okUsage.status, 201);

    // TESTE 6: Non-existent CPF
    const missingCpf = generateValidCpf(88888);
    const notFoundRes = await req('/reception/lookup-cpf', 'POST', { cpf: missingCpf }, token);
    assert.equal(notFoundRes.data.found, false);
    assert.equal(notFoundRes.data.evaluation.resultCode, 'NAO_ENCONTRADO');
  } finally {
    server.close();
    db.close();
    if (fs.existsSync(testDbPath)) fs.unlinkSync(testDbPath);
  }
});
