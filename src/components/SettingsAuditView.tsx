import { useEffect, useState, type FormEvent } from 'react';
import { Settings, Play, Download, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { ConfirmDialog } from './ui/ConfirmDialog';

const PAYMENT_METHOD_OPTIONS = [
  { id: 'PIX', label: 'PIX' },
  { id: 'DINHEIRO', label: 'Dinheiro' },
  { id: 'CARTAO_CREDITO', label: 'Cartão de Crédito' },
  { id: 'CARTAO_DEBITO', label: 'Cartão de Débito' },
  { id: 'BOLETO', label: 'Boleto Bancário' },
  { id: 'OUTROS', label: 'Outros' },
];

export function SettingsView({
  onSettingsUpdated,
  onNotify,
}: {
  onSettingsUpdated: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({
    institution_name: '',
    logo_url: '',
    default_monthly_amount_cents: 15000,
    default_due_day: 10,
    tolerance_days: 10,
    overdue_policy: 'EXIGIR_VENCIDAS_POS_TOLERANCIA',
    allow_tolerance_usage: true,
    accepted_payment_methods: ['PIX', 'DINHEIRO', 'CARTAO_CREDITO', 'CARTAO_DEBITO', 'BOLETO', 'OUTROS'],
  });

  const [confirmClearDemo, setConfirmClearDemo] = useState(false);

  useEffect(() => {
    apiRequest<{ settings: any }>('/settings')
      .then((res) => {
        const s = res.settings;
        setForm({
          institution_name: s.institution_name || '',
          logo_url: s.logo_url || '',
          default_monthly_amount_cents: s.default_monthly_amount_cents || 15000,
          default_due_day: s.default_due_day || 10,
          tolerance_days: s.tolerance_days ?? 10,
          overdue_policy: s.overdue_policy || 'EXIGIR_VENCIDAS_POS_TOLERANCIA',
          allow_tolerance_usage: s.allow_tolerance_usage === 1,
          accepted_payment_methods: s.accepted_payment_methods || [],
        });
      })
      .catch((err) => onNotify('error', err.message))
      .finally(() => setLoading(false));
  }, []);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      onNotify('success', 'Configurações salvas e regras de autorização recalculadas no servidor.');
      onSettingsUpdated();
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao salvar configurações.');
    }
  }

  async function handleRunAutomation() {
    try {
      const res = await apiRequest<{ result: any }>('/admin/run-automation', { method: 'POST' });
      const r = res.result;
      onNotify(
        'success',
        `Motor automático executado: ${r.generatedBillings} cobranças geradas, ${r.markedOverdue} vencidas, ${r.newlyBlocked} bloqueio(s), ${r.newlyUnblocked} liberação(ões).`
      );
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao executar automação.');
    }
  }

  async function handleBackup() {
    try {
      const backup = await apiRequest('/admin/backup');
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `radiocontrol-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify('success', 'Backup completo exportado (LGPD/segurança).');
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao exportar backup.');
    }
  }

  async function handleClearDemo() {
    setConfirmClearDemo(false);
    try {
      const res = await apiRequest<{ message: string }>('/admin/clear-demo', { method: 'POST' });
      onNotify('success', res.message);
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao limpar dados de demonstração.');
    }
  }

  function toggleMethod(id: string) {
    setForm((prev) => {
      const exists = prev.accepted_payment_methods.includes(id);
      const next = exists
        ? prev.accepted_payment_methods.filter((m) => m !== id)
        : [...prev.accepted_payment_methods, id];
      return { ...prev, accepted_payment_methods: next };
    });
  }

  if (loading) {
    return <div className="p-8 text-center text-sm text-slate-500">Carregando configurações...</div>;
  }

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Configurações do Sistema</h2>
        <p className="text-sm text-slate-500">
          Parâmetros institucionais, regra de tolerância (padrão 10 dias corridos), cobrança e rotinas automáticas.
        </p>
      </div>

      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <Settings className="w-4 h-4 text-blue-700" />
          <span>Parâmetros Gerais e Regras de Autorização</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nome da Instituição *
            </label>
            <input
              required
              value={form.institution_name}
              onChange={(e) => setForm({ ...form, institution_name: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              URL do Logotipo (opcional)
            </label>
            <input
              value={form.logo_url}
              onChange={(e) => setForm({ ...form, logo_url: e.target.value })}
              placeholder="https://..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Valor Padrão da Mensalidade (R$)
            </label>
            <input
              type="number"
              step="0.01"
              required
              value={(form.default_monthly_amount_cents / 100).toFixed(2)}
              onChange={(e) =>
                setForm({
                  ...form,
                  default_monthly_amount_cents: Math.round(Number(e.target.value) * 100),
                })
              }
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Dia de Vencimento Padrão (1 a 28)
            </label>
            <input
              type="number"
              min={1}
              max={28}
              required
              value={form.default_due_day}
              onChange={(e) => setForm({ ...form, default_due_day: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Prazo de Tolerância (dias corridos após vencimento)
            </label>
            <input
              type="number"
              min={0}
              max={60}
              required
              value={form.tolerance_days}
              onChange={(e) => setForm({ ...form, tolerance_days: Number(e.target.value) })}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Política de Múltiplas Competências Vencidas
            </label>
            <select
              value={form.overdue_policy}
              onChange={(e) => setForm({ ...form, overdue_policy: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="EXIGIR_VENCIDAS_POS_TOLERANCIA">
                Exigir regularização de vencidas após tolerância (Padrão)
              </option>
              <option value="SOMENTE_VIGENTE">
                Avaliar somente a competência vigente
              </option>
            </select>
          </div>
        </div>

        <div>
          <span className="block text-xs font-medium text-slate-700 mb-2">
            Formas de Pagamento Aceitas
          </span>
          <div className="flex flex-wrap gap-3">
            {PAYMENT_METHOD_OPTIONS.map((opt) => (
              <label
                key={opt.id}
                className="inline-flex items-center gap-2 text-xs text-slate-700 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-lg cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={form.accepted_payment_methods.includes(opt.id)}
                  onChange={() => toggleMethod(opt.id)}
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={form.allow_tolerance_usage}
            onChange={(e) => setForm({ ...form, allow_tolerance_usage: e.target.checked })}
          />
          <span>Permitir utilização do Raio-X durante o prazo de tolerância com alerta na recepção</span>
        </label>

        <div className="flex justify-end pt-3 border-t border-slate-100">
          <button
            type="submit"
            className="px-5 py-2.5 text-sm font-semibold bg-blue-800 hover:bg-blue-900 text-white rounded-lg"
          >
            Salvar Configurações
          </button>
        </div>
      </form>

      {/* Operations & LGPD */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900">
          Automação Backend, Backup e Dados de Demonstração
        </h3>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleRunAutomation}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-900 text-white rounded-lg"
          >
            <Play className="w-3.5 h-3.5" />
            Executar Rotina Automática Agora
          </button>
          <button
            type="button"
            onClick={handleBackup}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-lg"
          >
            <Download className="w-3.5 h-3.5" />
            Exportar Backup JSON (LGPD)
          </button>
          <button
            type="button"
            onClick={() => setConfirmClearDemo(true)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-red-50 border border-red-200 text-red-800 hover:bg-red-100 rounded-lg"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Remover Dados de Demonstração
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmClearDemo}
        title="Remover Dados de Demonstração"
        description="Esta ação removerá apenas os registros marcados como [Exemplo] para iniciar o uso em produção. Registros reais não serão afetados."
        variant="danger"
        confirmLabel="Remover Exemplos"
        onConfirm={handleClearDemo}
        onCancel={() => setConfirmClearDemo(false)}
      />
    </div>
  );
}

export function AuditView({
  onNotify,
}: {
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<{ logs: any[] }>('/audit-logs')
      .then((res) => setLogs(res.logs))
      .catch((err) => onNotify('error', err.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Registro de Auditoria e Segurança</h2>
        <p className="text-sm text-slate-500">
          Trilha imutável de operações críticas: cadastros, vínculos, pagamentos, bloqueios, liberações e consultas.
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Carregando trilha de auditoria...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">Data / Hora</th>
                  <th className="py-3 px-3 font-medium">Ação</th>
                  <th className="py-3 px-3 font-medium">Descrição</th>
                  <th className="py-3 px-4 font-medium">Responsável</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(l.created_at + (l.created_at.endsWith('Z') ? '' : 'Z')).toLocaleString('pt-BR')}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-xs font-medium text-blue-800 whitespace-nowrap">
                      {l.action}
                    </td>
                    <td className="py-2.5 px-3 text-slate-800">{l.description}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {l.user_name} ({l.user_role})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
