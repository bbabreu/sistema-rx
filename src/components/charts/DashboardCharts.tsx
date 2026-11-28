import { formatCurrencyCents } from '../../domain/rules';

export interface MonthSeriesPoint {
  label: string;
  month: number;
  year: number;
  revenueCents: number;
  paymentsCount: number;
  newPatients: number;
  paidBillings: number;
  overdueBillings: number;
  xrayCount: number;
}

export interface PaymentMethodStat {
  method: string;
  count: number;
  total_cents: number;
}

const METHOD_LABELS: Record<string, string> = {
  PIX: 'PIX',
  DINHEIRO: 'Dinheiro',
  CARTAO_CREDITO: 'Cartão de Crédito',
  CARTAO_DEBITO: 'Cartão de Débito',
  BOLETO: 'Boleto Bancário',
  OUTROS: 'Outros',
};

function BarChartCard({
  title,
  subtitle,
  data,
  valueFormatter,
  barColor,
}: {
  title: string;
  subtitle: string;
  data: Array<{ label: string; value: number }>;
  valueFormatter: (v: number) => string;
  barColor: string;
}) {
  const maxVal = Math.max(1, ...data.map((d) => d.value));

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5">
      <div className="mb-4">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
      </div>
      <div className="h-44 flex items-end justify-between gap-2 pt-4">
        {data.map((item) => {
          const pct = Math.max(4, Math.round((item.value / maxVal) * 100));
          return (
            <div key={item.label} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
              <span className="text-[11px] font-mono tabular-nums text-slate-700 truncate max-w-full">
                {valueFormatter(item.value)}
              </span>
              <div className="w-full h-28 bg-slate-100 rounded-md flex items-end overflow-hidden">
                <div
                  className={`w-full rounded-t-md transition-all ${barColor}`}
                  style={{ height: `${pct}%` }}
                  title={`${item.label}: ${valueFormatter(item.value)}`}
                />
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {item.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function LineChartCard({
  title,
  subtitle,
  data,
  strokeColor,
}: {
  title: string;
  subtitle: string;
  data: Array<{ label: string; value: number }>;
  strokeColor: string;
}) {
  const maxVal = Math.max(1, ...data.map((d) => d.value));
  const w = 360;
  const h = 110;
  const padX = 18;
  const padY = 16;
  const stepX = data.length > 1 ? (w - padX * 2) / (data.length - 1) : 0;

  const points = data.map((d, idx) => {
    const x = padX + idx * stepX;
    const y = h - padY - (d.value / maxVal) * (h - padY * 2);
    return { x, y, ...d };
  });

  const polylinePoints = points.map((p) => `${p.x},${p.y}`).join(' ');

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5">
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>
      </div>
      <svg viewBox={`0 0 ${w} ${h + 24}`} className="w-full h-44 overflow-visible">
        <line x1={padX} y1={h - padY} x2={w - padX} y2={h - padY} stroke="#e2e8f0" strokeWidth="1" />
        {points.length > 1 && (
          <polyline
            fill="none"
            stroke={strokeColor}
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polylinePoints}
          />
        )}
        {points.map((p) => (
          <g key={p.label}>
            <circle cx={p.x} cy={p.y} r="4" fill="#ffffff" stroke={strokeColor} strokeWidth="2.5" />
            <text
              x={p.x}
              y={p.y - 9}
              textAnchor="middle"
              className="fill-slate-700 text-[10px] font-mono"
            >
              {p.value}
            </text>
            <text
              x={p.x}
              y={h + 10}
              textAnchor="middle"
              className="fill-slate-500 text-[10px] font-mono"
            >
              {p.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

function formatCompactBrl(cents: number): string {
  const reais = cents / 100;
  if (Number.isInteger(reais)) {
    return `R$${reais}`;
  }
  return `R$${reais.toFixed(0)}`;
}

export function DashboardCharts({
  monthsSeries,
  paymentByMethod,
}: {
  monthsSeries: MonthSeriesPoint[];
  paymentByMethod: PaymentMethodStat[];
}) {
  const maxMethodCents = Math.max(1, ...paymentByMethod.map((m) => m.total_cents));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
      <BarChartCard
        title="Receita Mensal"
        subtitle="Total recebido por competência (R$)"
        data={monthsSeries.map((m) => ({ label: m.label, value: m.revenueCents }))}
        valueFormatter={(v) => formatCompactBrl(v)}
        barColor="bg-blue-700"
      />

      <LineChartCard
        title="Evolução de Pagamentos"
        subtitle="Quantidade de quitações confirmadas"
        data={monthsSeries.map((m) => ({ label: m.label, value: m.paymentsCount }))}
        strokeColor="#0284c7"
      />

      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="mb-4">
          <h3 className="text-sm font-semibold text-slate-900">Pagamentos por Forma</h3>
          <p className="text-xs text-slate-500 mt-0.5">Distribuição financeira acumulada</p>
        </div>
        {paymentByMethod.length === 0 ? (
          <p className="text-sm text-slate-500 py-8 text-center">Nenhum pagamento registrado.</p>
        ) : (
          <div className="space-y-3">
            {paymentByMethod.map((item) => {
              const pct = Math.max(4, Math.round((item.total_cents / maxMethodCents) * 100));
              return (
                <div key={item.method} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">
                      {METHOD_LABELS[item.method] || item.method} ({item.count})
                    </span>
                    <span className="font-mono tabular-nums text-slate-900 font-medium">
                      {formatCurrencyCents(item.total_cents)}
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-blue-600 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <LineChartCard
        title="Evolução de Pacientes Cadastrados"
        subtitle="Novos titulares por mês"
        data={monthsSeries.map((m) => ({ label: m.label, value: m.newPatients }))}
        strokeColor="#1d4ed8"
      />

      <div className="bg-white border border-slate-200 rounded-xl p-5">
        <div className="mb-4">
          <h3 className="text-sm font-semibold text-slate-900">Inadimplência por Competência</h3>
          <p className="text-xs text-slate-500 mt-0.5">Pagas vs. pendentes/vencidas</p>
        </div>
        <div className="h-44 flex items-end justify-between gap-2 pt-2">
          {monthsSeries.map((m) => {
            const total = Math.max(1, m.paidBillings + m.overdueBillings);
            const paidPct = Math.round((m.paidBillings / total) * 100);
            const overduePct = Math.round((m.overdueBillings / total) * 100);
            return (
              <div key={m.label} className="flex-1 flex flex-col items-center gap-1.5 min-w-0">
                <span className="text-[10px] font-mono tabular-nums text-slate-600">
                  {m.paidBillings}/{m.overdueBillings}
                </span>
                <div className="w-full h-28 bg-slate-100 rounded-md flex flex-col justify-end overflow-hidden">
                  {m.overdueBillings > 0 && (
                    <div
                      className="w-full bg-red-500"
                      style={{ height: `${Math.max(8, overduePct)}%` }}
                      title={`Em atraso: ${m.overdueBillings}`}
                    />
                  )}
                  {m.paidBillings > 0 && (
                    <div
                      className="w-full bg-emerald-600"
                      style={{ height: `${Math.max(8, paidPct)}%` }}
                      title={`Pagas: ${m.paidBillings}`}
                    />
                  )}
                </div>
                <span className="text-[11px] font-mono tabular-nums text-slate-500">{m.label}</span>
              </div>
            );
          })}
        </div>
        <div className="mt-2 flex items-center gap-4 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-emerald-600 rounded-xs inline-block" /> Pagas
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 bg-red-500 rounded-xs inline-block" /> Em aberto/vencidas
          </span>
        </div>
      </div>

      <BarChartCard
        title="Utilizações do Raio-X por Mês"
        subtitle="Atendimentos efetivados no equipamento"
        data={monthsSeries.map((m) => ({ label: m.label, value: m.xrayCount }))}
        valueFormatter={(v) => String(v)}
        barColor="bg-sky-700"
      />
    </div>
  );
}
