import { useEffect, useState } from 'react';
import { FileSpreadsheet, FileDown, Printer } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCpf } from '../domain/cpf';
import { formatCompetence, formatCurrencyCents, formatDateBr } from '../domain/rules';
import { exportToExcel, exportToPdf } from '../utils/export';
import { StatusBadge } from './ui/StatusBadge';

export function ReportsView({
  onNotify,
}: {
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [section, setSection] = useState<'financial' | 'patients' | 'usage'>('financial');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);

  async function loadReports() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (month) qs.set('month', month);
      if (year) qs.set('year', year);
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);
      const res = await apiRequest(`/reports/summary?${qs.toString()}`);
      setData(res);
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao gerar relatórios.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadReports();
  }, [month, year]);

  function handleExportExcel() {
    if (!data) return;
    if (section === 'financial') {
      exportToExcel(
        'relatorio-financeiro-radiocontrol.xlsx',
        'Financeiro',
        ['Titular', 'CPF', 'Competência', 'Vencimento', 'Pagamento', 'Forma', 'Status', 'Valor'],
        data.financial.billings.map((b: any) => [
          b.patient_name,
          formatCpf(b.patient_cpf),
          formatCompetence(b.competence_month, b.competence_year),
          formatDateBr(b.due_date),
          formatDateBr(b.paid_at),
          b.payment_method || '—',
          b.status,
          formatCurrencyCents(b.amount_cents),
        ])
      );
    } else if (section === 'patients') {
      exportToExcel(
        'relatorio-pacientes-radiocontrol.xlsx',
        'Pacientes',
        ['Nome', 'CPF', 'Telefone', 'Cidade', 'Status', 'Acesso Raio-X'],
        data.patientsSummary.patients.map((p: any) => [
          p.full_name,
          formatCpf(p.cpf),
          p.phone,
          p.city || '—',
          p.status,
          p.authorized ? 'Autorizado' : 'Bloqueado',
        ])
      );
    } else {
      exportToExcel(
        'relatorio-utilizacoes-radiocontrol.xlsx',
        'Utilizações Raio-X',
        ['Data/Hora', 'Paciente', 'CPF', 'Vínculo', 'Titular', 'Competência', 'Responsável'],
        data.usageSummary.usages.map((u: any) => [
          new Date(u.used_at).toLocaleString('pt-BR'),
          u.person_name,
          formatCpf(u.person_cpf),
          u.person_type,
          u.titular_name,
          formatCompetence(u.competence_month, u.competence_year),
          u.responsible_user_name,
        ])
      );
    }
    onNotify('success', 'Arquivo Excel (.xlsx) exportado com sucesso.');
  }

  function handleExportPdf() {
    if (!data) return;
    if (section === 'financial') {
      exportToPdf(
        'relatorio-financeiro-radiocontrol.pdf',
        'Relatório Financeiro — RadioControl',
        `Receita recebida: ${formatCurrencyCents(data.financial.receivedCents)}`,
        ['Titular', 'CPF', 'Comp.', 'Venc.', 'Status', 'Valor'],
        data.financial.billings.map((b: any) => [
          b.patient_name,
          formatCpf(b.patient_cpf),
          formatCompetence(b.competence_month, b.competence_year),
          formatDateBr(b.due_date),
          b.status,
          formatCurrencyCents(b.amount_cents),
        ])
      );
    } else if (section === 'patients') {
      exportToPdf(
        'relatorio-pacientes-radiocontrol.pdf',
        'Relatório de Pacientes — RadioControl',
        `Titulares: ${data.patientsSummary.totalPatients} | Dependentes: ${data.patientsSummary.totalDependents}`,
        ['Nome', 'CPF', 'Telefone', 'Status', 'Acesso'],
        data.patientsSummary.patients.map((p: any) => [
          p.full_name,
          formatCpf(p.cpf),
          p.phone,
          p.status,
          p.authorized ? 'Autorizado' : 'Bloqueado',
        ])
      );
    } else {
      exportToPdf(
        'relatorio-utilizacoes-radiocontrol.pdf',
        'Relatório de Utilizações do Raio-X — RadioControl',
        `Total de atendimentos: ${data.usageSummary.totalUsages}`,
        ['Data/Hora', 'Paciente', 'Tipo', 'Titular', 'Competência', 'Responsável'],
        data.usageSummary.usages.map((u: any) => [
          new Date(u.used_at).toLocaleString('pt-BR'),
          u.person_name,
          u.person_type,
          u.titular_name,
          formatCompetence(u.competence_month, u.competence_year),
          u.responsible_user_name,
        ])
      );
    }
    onNotify('success', 'Arquivo PDF gerado com sucesso.');
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Relatórios Gerenciais</h2>
          <p className="text-sm text-slate-500">
            Relatórios financeiros, cadastrais e de utilização do Raio-X com exportação Excel, PDF e impressão.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Exportar Excel
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-blue-800 hover:bg-blue-900 text-white rounded-lg"
          >
            <FileDown className="w-4 h-4" />
            Exportar PDF
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 rounded-lg"
          >
            <Printer className="w-4 h-4" />
            Imprimir
          </button>
        </div>
      </div>

      {/* Category Switch + Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4 no-print">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {[
            { id: 'financial', label: 'Financeiros' },
            { id: 'patients', label: 'Pacientes' },
            { id: 'usage', label: 'Utilizações Raio-X' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id as any)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                section === tab.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Mês competência"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="">Todos os meses</option>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                Mês {String(m).padStart(2, '0')}
              </option>
            ))}
          </select>
          <input
            aria-label="Ano competência"
            type="number"
            value={year}
            onChange={(e) => setYear(e.target.value)}
            placeholder="Ano"
            className="w-20 px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
          />
          <input
            aria-label="Período início"
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
          />
          <input
            aria-label="Período fim"
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
          />
          <button
            type="button"
            onClick={loadReports}
            className="px-3 py-1.5 text-xs font-medium bg-slate-800 text-white rounded-lg"
          >
            Filtrar
          </button>
        </div>
      </div>

      {loading || !data ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
          Gerando relatório...
        </div>
      ) : (
        <>
          {section === 'financial' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <span className="text-xs text-slate-500">Mensalidades Recebidas ({data.financial.receivedCount})</span>
                  <p className="mt-1 text-xl font-bold font-mono tabular-nums text-emerald-700">
                    {formatCurrencyCents(data.financial.receivedCents)}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <span className="text-xs text-slate-500">Mensalidades Pendentes ({data.financial.pendingCount})</span>
                  <p className="mt-1 text-xl font-bold font-mono tabular-nums text-amber-700">
                    {formatCurrencyCents(data.financial.pendingCents)}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-4">
                  <span className="text-xs text-slate-500">Mensalidades Vencidas ({data.financial.overdueCount})</span>
                  <p className="mt-1 text-xl font-bold font-mono tabular-nums text-red-700">
                    {formatCurrencyCents(data.financial.overdueCents)}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <h3 className="text-sm font-semibold text-slate-900 mb-3">
                    Receita por Forma de Pagamento
                  </h3>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
                        <th className="py-2">Forma</th>
                        <th className="py-2 text-center">Qtd</th>
                        <th className="py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.financial.revenueByMethod.map((r: any) => (
                        <tr key={r.method}>
                          <td className="py-2 font-medium">{r.method}</td>
                          <td className="py-2 text-center font-mono">{r.count}</td>
                          <td className="py-2 text-right font-mono tabular-nums font-medium">
                            {formatCurrencyCents(r.total_cents)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <h3 className="text-sm font-semibold text-slate-900 mb-3">
                    Receita e Inadimplência por Competência
                  </h3>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs text-slate-500 text-left">
                        <th className="py-2">Competência</th>
                        <th className="py-2 text-right">Recebido</th>
                        <th className="py-2 text-right">Vencido</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.financial.revenueByCompetence.map((c: any) => (
                        <tr key={c.competence}>
                          <td className="py-2 font-mono">{c.competence}</td>
                          <td className="py-2 text-right font-mono tabular-nums text-emerald-700">
                            {formatCurrencyCents(c.received_cents)}
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums text-red-700">
                            {formatCurrencyCents(c.overdue_cents)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {section === 'patients' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {[
                  { label: 'Titulares', val: data.patientsSummary.totalPatients },
                  { label: 'Dependentes', val: data.patientsSummary.totalDependents },
                  { label: 'Ativos', val: data.patientsSummary.active },
                  { label: 'Inativos', val: data.patientsSummary.inactive },
                  { label: 'Autorizados', val: data.patientsSummary.authorized },
                  { label: 'Bloqueados', val: data.patientsSummary.blocked },
                ].map((s) => (
                  <div key={s.label} className="bg-white border border-slate-200 rounded-xl p-4">
                    <span className="text-xs text-slate-500">{s.label}</span>
                    <p className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">{s.val}</p>
                  </div>
                ))}
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-3 px-4 font-medium">Titular</th>
                      <th className="py-3 px-3 font-medium">CPF</th>
                      <th className="py-3 px-3 font-medium">Telefone</th>
                      <th className="py-3 px-3 font-medium">Status Cadastral</th>
                      <th className="py-3 px-4 font-medium">Situação Raio-X</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.patientsSummary.patients.map((p: any) => (
                      <tr key={p.id}>
                        <td className="py-2.5 px-4 font-medium">{p.full_name}</td>
                        <td className="py-2.5 px-3 font-mono">{formatCpf(p.cpf)}</td>
                        <td className="py-2.5 px-3 font-mono text-xs">{p.phone}</td>
                        <td className="py-2.5 px-3">
                          <StatusBadge color={p.status === 'ATIVO' ? 'green' : 'gray'} label={p.status} />
                        </td>
                        <td className="py-2.5 px-4">
                          <StatusBadge
                            color={p.status !== 'ATIVO' ? 'gray' : p.authorized ? 'green' : 'red'}
                            label={p.status !== 'ATIVO' ? 'Inativo' : p.authorized ? 'Autorizado' : 'Bloqueado'}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'usage' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Total de Utilizações', val: data.usageSummary.totalUsages },
                  { label: 'Por Titulares', val: data.usageSummary.titularUsages },
                  { label: 'Por Dependentes', val: data.usageSummary.dependentUsages },
                  { label: 'Consultas Negadas', val: data.usageSummary.deniedQueriesCount },
                ].map((s) => (
                  <div key={s.label} className="bg-white border border-slate-200 rounded-xl p-4">
                    <span className="text-xs text-slate-500">{s.label}</span>
                    <p className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900">{s.val}</p>
                  </div>
                ))}
              </div>

              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-3 px-4 font-medium">Data / Hora</th>
                      <th className="py-3 px-3 font-medium">Paciente</th>
                      <th className="py-3 px-3 font-medium">Vínculo</th>
                      <th className="py-3 px-3 font-medium">Titular</th>
                      <th className="py-3 px-3 font-medium">Competência</th>
                      <th className="py-3 px-4 font-medium">Responsável</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.usageSummary.usages.map((u: any) => (
                      <tr key={u.id}>
                        <td className="py-2.5 px-4 font-mono text-xs">
                          {new Date(u.used_at).toLocaleString('pt-BR')}
                        </td>
                        <td className="py-2.5 px-3 font-medium">{u.person_name}</td>
                        <td className="py-2.5 px-3 text-xs">{u.person_type}</td>
                        <td className="py-2.5 px-3 text-xs">{u.titular_name}</td>
                        <td className="py-2.5 px-3 font-mono">
                          {formatCompetence(u.competence_month, u.competence_year)}
                        </td>
                        <td className="py-2.5 px-4 text-xs">{u.responsible_user_name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
