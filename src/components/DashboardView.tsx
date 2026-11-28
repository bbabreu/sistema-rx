import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCpf } from '../domain/cpf';
import { formatCompetence, formatCurrencyCents, formatDateBr } from '../domain/rules';
import { DashboardCharts, type MonthSeriesPoint, type PaymentMethodStat } from './charts/DashboardCharts';
import { StatusBadge } from './ui/StatusBadge';

interface DashboardData {
  kpis: {
    totalPatients: number;
    totalDependents: number;
    totalPeople: number;
    activePatients: number;
    delinquentPatients: number;
    paidThisMonthCount: number;
    pendingThisMonthCount: number;
    monthRevenueCents: number;
    authorizedPeople: number;
    blockedPeople: number;
    tolerancePatientsCount: number;
    blockedPatientsCount: number;
  };
  charts: {
    monthsSeries: MonthSeriesPoint[];
    paymentByMethod: PaymentMethodStat[];
  };
  alerts: {
    upcomingDue: Array<any>;
    overdueInTolerance: Array<any>;
    nearBlock: Array<any>;
    blocked: Array<any>;
    recentPayments: Array<any>;
  };
  settings: {
    toleranceDays: number;
    institutionName: string;
  };
}

export function DashboardView({
  onNavigate,
  onNotify,
}: {
  onNavigate: (tab: string) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  async function loadDashboard() {
    setLoading(true);
    try {
      const res = await apiRequest<DashboardData>('/dashboard');
      setData(res);
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao carregar indicadores.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { kpis, charts, alerts } = data;

  const kpiCards = [
    { label: 'Total de Pacientes (Titulares)', value: kpis.totalPatients, tone: 'neutral' },
    { label: 'Total de Dependentes', value: kpis.totalDependents, tone: 'neutral' },
    { label: 'Total de Pessoas Cadastradas', value: kpis.totalPeople, tone: 'blue' },
    { label: 'Pacientes Ativos', value: kpis.activePatients, tone: 'neutral' },
    { label: 'Pacientes Inadimplentes', value: kpis.delinquentPatients, tone: 'red' },
    { label: 'Mensalidades Pagas no Mês', value: kpis.paidThisMonthCount, tone: 'green' },
    { label: 'Mensalidades Pendentes', value: kpis.pendingThisMonthCount, tone: 'amber' },
    {
      label: 'Receita Recebida no Mês',
      value: formatCurrencyCents(kpis.monthRevenueCents),
      tone: 'green',
    },
    { label: 'Pessoas Autorizadas (Raio-X)', value: kpis.authorizedPeople, tone: 'green' },
    { label: 'Pessoas Bloqueadas', value: kpis.blockedPeople, tone: 'red' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Painel Operacional e Financeiro</h2>
          <p className="text-sm text-slate-500">
            {data.settings.institutionName} · Tolerância configurada: {data.settings.toleranceDays} dias corridos.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadDashboard}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Atualizar
          </button>
          <button
            type="button"
            onClick={() => onNavigate('reception')}
            className="px-4 py-2 text-xs font-medium text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors whitespace-nowrap"
          >
            Consulta Rápida CPF
          </button>
        </div>
      </div>

      {/* 10 KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        {kpiCards.map((card) => {
          const valColor =
            card.tone === 'green'
              ? 'text-emerald-700'
              : card.tone === 'red'
              ? 'text-red-700'
              : card.tone === 'amber'
              ? 'text-amber-700'
              : card.tone === 'blue'
              ? 'text-blue-800'
              : 'text-slate-900';
          return (
            <div
              key={card.label}
              className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col justify-between"
            >
              <span className="text-xs font-medium text-slate-500 leading-snug">{card.label}</span>
              <span className={`mt-2 text-2xl font-bold font-mono tabular-nums ${valColor}`}>
                {card.value}
              </span>
            </div>
          );
        })}
      </div>

      {/* 6 Charts */}
      <DashboardCharts
        monthsSeries={charts.monthsSeries}
        paymentByMethod={charts.paymentByMethod}
      />

      {/* Alerts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Bloqueados e Próximos do Bloqueio */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Pacientes Bloqueados e Próximos do Bloqueio
            </h3>
            <StatusBadge
              color={alerts.blocked.length > 0 ? 'red' : 'green'}
              label={`${alerts.blocked.length} bloqueado(s)`}
            />
          </div>
          {alerts.blocked.length === 0 && alerts.nearBlock.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">Nenhum paciente bloqueado ou próximo do bloqueio.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {alerts.blocked.map((b) => (
                <div key={`blk-${b.patientId}`} className="py-2.5 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{b.name}</p>
                    <p className="text-xs text-slate-500 font-mono">{formatCpf(b.cpf)}</p>
                    <p className="text-xs text-red-700 mt-0.5">{b.blockReason}</p>
                  </div>
                  <StatusBadge color="red" label="Bloqueado" />
                </div>
              ))}
              {alerts.nearBlock.map((nb) => (
                <div key={`nb-${nb.patientId}`} className="py-2.5 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{nb.name}</p>
                    <p className="text-xs text-slate-500 font-mono">
                      {formatCpf(nb.cpf)} · Venc. {formatDateBr(nb.dueDate)}
                    </p>
                  </div>
                  <StatusBadge
                    color="yellow"
                    label={`Bloqueio em ${nb.daysRemaining}d`}
                  />
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Em Atraso (Tolerância) e Próximos do Vencimento */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Mensalidades em Atraso e Próximas do Vencimento
            </h3>
            <StatusBadge
              color={alerts.overdueInTolerance.length > 0 ? 'yellow' : 'green'}
              label={`${alerts.overdueInTolerance.length} em tolerância`}
            />
          </div>
          {alerts.overdueInTolerance.length === 0 && alerts.upcomingDue.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">Nenhuma pendência próxima ou em atraso.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {alerts.overdueInTolerance.map((o) => (
                <div key={`ov-${o.patientId}`} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{o.name}</p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      Comp. {o.competence} · {o.daysOverdue}d de atraso · {formatCurrencyCents(o.amountCents)}
                    </p>
                  </div>
                  <StatusBadge color="yellow" label="Em Tolerância" />
                </div>
              ))}
              {alerts.upcomingDue.map((u) => (
                <div key={`up-${u.id}`} className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{u.full_name}</p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      Vence em {formatDateBr(u.due_date)} ·{' '}
                      {formatCompetence(u.competence_month, u.competence_year)} ·{' '}
                      {formatCurrencyCents(u.amount_cents)}
                    </p>
                  </div>
                  <StatusBadge color="gray" label="A Vencer" />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recent Payments */}
      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-slate-900">Pagamentos Realizados Recentemente</h3>
          <button
            type="button"
            onClick={() => onNavigate('payments')}
            className="text-xs font-medium text-blue-700 hover:underline"
          >
            Ver todos
          </button>
        </div>
        {alerts.recentPayments.length === 0 ? (
          <p className="text-sm text-slate-500">Nenhum pagamento registrado ainda.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2 pr-4 font-medium">Titular</th>
                  <th className="py-2 px-3 font-medium">Competência</th>
                  <th className="py-2 px-3 font-medium">Data</th>
                  <th className="py-2 px-3 font-medium">Forma</th>
                  <th className="py-2 pl-3 font-medium text-right">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {alerts.recentPayments.map((py) => (
                  <tr key={py.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4 font-medium text-slate-900">{py.full_name}</td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                      {formatCompetence(py.competence_month, py.competence_year)}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                      {formatDateBr(py.payment_date)}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700">{py.payment_method}</td>
                    <td className="py-2.5 pl-3 font-mono tabular-nums text-right font-medium text-emerald-700">
                      {formatCurrencyCents(py.amount_cents)}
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
