import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCpf } from '../domain/cpf';
import { formatCompetence } from '../domain/rules';
import { StatusBadge } from './ui/StatusBadge';

export function HistoryView({
  initialMode = 'queries',
  onNotify,
}: {
  initialMode?: 'queries' | 'usages';
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [mode, setMode] = useState<'queries' | 'usages'>(initialMode);
  const [queries, setQueries] = useState<any[]>([]);
  const [usages, setUsages] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [resultFilter, setResultFilter] = useState('ALL');
  const [userFilter, setUserFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  async function loadData() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (dateFrom) qs.set('dateFrom', dateFrom);
      if (dateTo) qs.set('dateTo', dateTo);

      if (mode === 'queries') {
        if (resultFilter !== 'ALL') qs.set('result', resultFilter);
        if (userFilter) qs.set('user', userFilter);
        const res = await apiRequest<{ queries: any[] }>(`/cpf-queries?${qs.toString()}`);
        setQueries(res.queries);
      } else {
        const res = await apiRequest<{ usages: any[] }>(`/xray-usage?${qs.toString()}`);
        setUsages(res.usages);
      }
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao carregar histórico.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [mode, resultFilter]);

  function resultBadge(code: string) {
    if (code === 'AUTORIZADO_PAGO' || code === 'AUTORIZADO_NO_PRAZO') {
      return <StatusBadge color="green" label={code === 'AUTORIZADO_PAGO' ? 'Autorizado (Pago)' : 'Autorizado (No Prazo)'} />;
    }
    if (code === 'AUTORIZADO_TOLERANCIA') {
      return <StatusBadge color="yellow" label="Autorizado (Tolerância)" />;
    }
    if (code === 'CADASTRO_INATIVO' || code === 'NAO_ENCONTRADO') {
      return <StatusBadge color="gray" label={code === 'CADASTRO_INATIVO' ? 'Inativo' : 'Não Encontrado'} />;
    }
    return <StatusBadge color="red" label="Bloqueado" />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            {mode === 'queries'
              ? 'Histórico de Consultas de CPF'
              : 'Histórico de Utilizações do Raio-X'}
          </h2>
          <p className="text-sm text-slate-500">
            Diferenciação clara entre consultas de verificação na recepção e exames efetivamente realizados.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setMode('queries')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              mode === 'queries' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Consultas de CPF
          </button>
          <button
            type="button"
            onClick={() => setMode('usages')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
              mode === 'usages' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Utilizações Raio-X
          </button>
        </div>
      </div>

      {/* Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          loadData();
        }}
        className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3"
      >
        <div className="lg:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="CPF ou nome..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
        </div>

        <input
          type="date"
          aria-label="Data inicial"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
        />

        <input
          type="date"
          aria-label="Data final"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
        />

        {mode === 'queries' ? (
          <select
            aria-label="Filtrar por resultado"
            value={resultFilter}
            onChange={(e) => setResultFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="ALL">Todos resultados</option>
            <option value="AUTORIZADO_PAGO">Autorizado (Pago)</option>
            <option value="AUTORIZADO_TOLERANCIA">Em Tolerância</option>
            <option value="BLOQUEADO_TOLERANCIA_ENCERRADA">Bloqueado (Titular)</option>
            <option value="BLOQUEADO_TITULAR_INADIMPLENTE">Bloqueado (Dependente)</option>
            <option value="CADASTRO_INATIVO">Inativo</option>
            <option value="NAO_ENCONTRADO">Não Encontrado</option>
          </select>
        ) : (
          <div className="hidden lg:block" />
        )}

        <div className="flex gap-2">
          {mode === 'queries' && (
            <input
              type="text"
              value={userFilter}
              onChange={(e) => setUserFilter(e.target.value)}
              placeholder="Usuário..."
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          )}
          <button
            type="submit"
            className="px-4 py-2 text-xs font-medium bg-slate-800 text-white rounded-lg whitespace-nowrap"
          >
            Aplicar
          </button>
        </div>
      </form>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Carregando registros...</div>
        ) : mode === 'queries' ? (
          queries.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">Nenhuma consulta registrada.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-3 px-4 font-medium">Data / Hora</th>
                    <th className="py-3 px-3 font-medium">CPF Consultado</th>
                    <th className="py-3 px-3 font-medium">Pessoa / Titular</th>
                    <th className="py-3 px-3 font-medium">Resultado</th>
                    <th className="py-3 px-3 font-medium">Utilizou Raio-X?</th>
                    <th className="py-3 px-4 font-medium">Operador</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {queries.map((q) => (
                    <tr key={q.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-slate-600">
                        {new Date(q.queried_at).toLocaleString('pt-BR')}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-800">
                        {formatCpf(q.queried_cpf)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="font-medium text-slate-900 block">
                          {q.person_name || '—'}
                        </span>
                        {q.person_type === 'DEPENDENTE' && (
                          <span className="text-xs text-slate-500">
                            Dep. de {q.titular_name}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        {resultBadge(q.result_code)}
                        {q.block_reason && (
                          <span className="block text-[11px] text-slate-500 mt-0.5 max-w-xs truncate">
                            {q.block_reason}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-xs">
                        {q.resulted_in_usage === 1 ? (
                          <StatusBadge color="green" label={`Sim (#${q.usage_id})`} />
                        ) : (
                          <span className="text-slate-500">Apenas consulta</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">
                        {q.responsible_user_name}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : usages.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">Nenhuma utilização registrada.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">Data / Hora</th>
                  <th className="py-3 px-3 font-medium">Paciente</th>
                  <th className="py-3 px-3 font-medium">CPF</th>
                  <th className="py-3 px-3 font-medium">Tipo / Titular</th>
                  <th className="py-3 px-3 font-medium">Competência</th>
                  <th className="py-3 px-3 font-medium">Autorização</th>
                  <th className="py-3 px-4 font-medium">Responsável</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {usages.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-slate-600">
                      {new Date(u.used_at).toLocaleString('pt-BR')}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="font-medium text-slate-900 block">{u.person_name}</span>
                      {u.notes && <span className="text-xs text-slate-500">{u.notes}</span>}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700">
                      {formatCpf(u.person_cpf)}
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-700">
                      {u.person_type === 'TITULAR' ? 'Titular' : `Dep. (${u.titular_name})`}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums">
                      {formatCompetence(u.competence_month, u.competence_year)}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusBadge
                        color={u.authorization_status === 'AUTORIZADO_TOLERANCIA' ? 'yellow' : 'green'}
                        label={u.authorization_status}
                      />
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">
                      {u.responsible_user_name}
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
