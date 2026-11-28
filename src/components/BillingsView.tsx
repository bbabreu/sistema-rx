import { useEffect, useState, type FormEvent } from 'react';
import { FileText, PlusCircle, Search, Edit3, CheckSquare } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCpf } from '../domain/cpf';
import { formatCompetence, formatCurrencyCents, formatDateBr } from '../domain/rules';
import { StatusBadge } from './ui/StatusBadge';
import { ConfirmDialog } from './ui/ConfirmDialog';

export function BillingsView({
  onSelectForPayment,
  onNotify,
}: {
  onSelectForPayment: (billing: any) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const now = new Date();
  const [billings, setBillings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [toleranceDays, setToleranceDays] = useState(10);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [monthFilter, setMonthFilter] = useState<string>('');
  const [yearFilter, setYearFilter] = useState<string>(String(now.getFullYear()));

  const [genMonth, setGenMonth] = useState(now.getMonth() + 1);
  const [genYear, setGenYear] = useState(now.getFullYear());
  const [confirmGen, setConfirmGen] = useState(false);

  const [editingBilling, setEditingBilling] = useState<any | null>(null);
  const [editForm, setEditForm] = useState({
    amount_cents: 15000,
    due_date: '',
    status: 'PENDENTE',
    notes: '',
  });

  async function loadBillings() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (monthFilter) qs.set('month', monthFilter);
      if (yearFilter) qs.set('year', yearFilter);
      const res = await apiRequest<{ billings: any[]; toleranceDays: number }>(
        `/billings?${qs.toString()}`
      );
      setBillings(res.billings);
      setToleranceDays(res.toleranceDays);
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao carregar mensalidades.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadBillings();
  }, [statusFilter, monthFilter, yearFilter]);

  async function handleGenerateBillings() {
    setConfirmGen(false);
    try {
      const res = await apiRequest<{ message: string }>('/billings/generate', {
        method: 'POST',
        body: JSON.stringify({ month: genMonth, year: genYear }),
      });
      onNotify('success', res.message);
      await loadBillings();
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao gerar mensalidades.');
    }
  }

  async function handleEmitBoleto(b: any) {
    try {
      await apiRequest(`/billings/${b.id}/emit-boleto`, { method: 'PATCH' });
      onNotify(
        'success',
        `Boleto emitido para ${b.patient_name}. Atenção: boleto emitido aguarda confirmação do pagamento.`
      );
      await loadBillings();
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao emitir boleto.');
    }
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingBilling) return;
    try {
      await apiRequest(`/billings/${editingBilling.id}`, {
        method: 'PUT',
        body: JSON.stringify(editForm),
      });
      onNotify('success', 'Mensalidade atualizada com registro de auditoria.');
      setEditingBilling(null);
      await loadBillings();
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao atualizar mensalidade.');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Controle de Mensalidades e Boletos</h2>
          <p className="text-sm text-slate-500">
            1 cobrança recorrente por titular ativo por competência. Tolerância configurada: {toleranceDays} dias corridos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded-lg p-1.5">
          <select
            aria-label="Mês para geração"
            value={genMonth}
            onChange={(e) => setGenMonth(Number(e.target.value))}
            className="px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
          >
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                {String(m).padStart(2, '0')}
              </option>
            ))}
          </select>
          <input
            aria-label="Ano para geração"
            type="number"
            value={genYear}
            onChange={(e) => setGenYear(Number(e.target.value))}
            className="w-20 px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
          />
          <button
            type="button"
            onClick={() => setConfirmGen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-800 hover:bg-blue-900 text-white rounded-md whitespace-nowrap"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            Gerar Mensalidades
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadBillings();
          }}
          className="flex-1 flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrar por paciente, CPF ou nº do boleto..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-medium bg-slate-800 text-white rounded-lg"
          >
            Filtrar
          </button>
        </form>

        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Filtrar mês"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="">Todos os meses</option>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                Mês {String(m).padStart(2, '0')}
              </option>
            ))}
          </select>

          <input
            aria-label="Filtrar ano"
            type="number"
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
            placeholder="Ano"
            className="w-24 px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
          />

          <select
            aria-label="Filtrar situação"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="ALL">Todas situações</option>
            <option value="PENDENTE">Pendente</option>
            <option value="EMITIDO">Emitido</option>
            <option value="VENCIDO">Vencido</option>
            <option value="PAGO">Pago</option>
            <option value="CANCELADO">Cancelado</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Carregando cobranças...</div>
        ) : billings.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhuma mensalidade encontrada para os filtros selecionados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">Titular</th>
                  <th className="py-3 px-3 font-medium">Competência</th>
                  <th className="py-3 px-3 font-medium">Boleto</th>
                  <th className="py-3 px-3 font-medium">Vencimento</th>
                  <th className="py-3 px-3 font-medium">Situação</th>
                  <th className="py-3 px-3 font-medium text-right">Valor</th>
                  <th className="py-3 px-4 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {billings.map((b) => {
                  const badgeColor =
                    b.status === 'PAGO'
                      ? 'green'
                      : b.in_tolerance
                      ? 'yellow'
                      : b.past_tolerance || b.status === 'VENCIDO'
                      ? 'red'
                      : b.status === 'CANCELADO'
                      ? 'gray'
                      : 'yellow';

                  const statusLabel =
                    b.status === 'PAGO'
                      ? 'Pago'
                      : b.in_tolerance
                      ? `Tolerância (${b.tolerance_days_remaining}d)`
                      : b.past_tolerance
                      ? `Vencido +${b.days_overdue}d`
                      : b.status;

                  return (
                    <tr key={b.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <span className="font-medium text-slate-900 block">{b.patient_name}</span>
                        <span className="text-xs font-mono text-slate-500">{formatCpf(b.patient_cpf)}</span>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums font-medium">
                        {formatCompetence(b.competence_month, b.competence_year)}
                      </td>
                      <td className="py-3 px-3 font-mono text-xs text-slate-600">
                        {b.boleto_id || '—'}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums">
                        {formatDateBr(b.due_date)}
                      </td>
                      <td className="py-3 px-3">
                        <StatusBadge color={badgeColor} label={statusLabel} />
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-right font-medium">
                        {formatCurrencyCents(b.amount_cents)}
                      </td>
                      <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                        {b.status !== 'PAGO' && b.status !== 'CANCELADO' && (
                          <>
                            <button
                              type="button"
                              onClick={() => onSelectForPayment(b)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-md"
                            >
                              <CheckSquare className="w-3 h-3" />
                              Quitar
                            </button>
                            {b.status === 'PENDENTE' && (
                              <button
                                type="button"
                                onClick={() => handleEmitBoleto(b)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                              >
                                <FileText className="w-3 h-3" />
                                Emitir Boleto
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBilling(b);
                                setEditForm({
                                  amount_cents: b.amount_cents,
                                  due_date: b.due_date,
                                  status: b.status,
                                  notes: b.notes || '',
                                });
                              }}
                              className="inline-flex items-center gap-1 text-xs text-slate-600 hover:underline"
                            >
                              <Edit3 className="w-3 h-3" />
                              Editar
                            </button>
                          </>
                        )}
                        {b.status === 'PAGO' && (
                          <span className="text-xs text-slate-500 font-mono">
                            Pago em {formatDateBr(b.paid_at)}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Modal */}
      {editingBilling && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">
              Editar Cobrança — {editingBilling.patient_name} (
              {formatCompetence(editingBilling.competence_month, editingBilling.competence_year)})
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Valor (R$)</label>
              <input
                type="number"
                step="0.01"
                required
                value={(editForm.amount_cents / 100).toFixed(2)}
                onChange={(e) =>
                  setEditForm({ ...editForm, amount_cents: Math.round(Number(e.target.value) * 100) })
                }
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Data de Vencimento</label>
              <input
                type="date"
                required
                value={editForm.due_date}
                onChange={(e) => setEditForm({ ...editForm, due_date: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
              <select
                value={editForm.status}
                onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="PENDENTE">PENDENTE</option>
                <option value="EMITIDO">EMITIDO</option>
                <option value="VENCIDO">VENCIDO</option>
                <option value="CANCELADO">CANCELADO</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Observações</label>
              <textarea
                rows={2}
                value={editForm.notes}
                onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingBilling(null)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium bg-blue-800 text-white rounded-lg"
              >
                Salvar Alterações
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={confirmGen}
        title="Gerar Mensalidades da Competência"
        description={`Confirma a geração automática de mensalidades para ${String(genMonth).padStart(2, '0')}/${genYear} para todos os titulares ativos que ainda não possuem cobrança nesta competência?`}
        confirmLabel="Gerar Mensalidades"
        onConfirm={handleGenerateBillings}
        onCancel={() => setConfirmGen(false)}
      />
    </div>
  );
}
