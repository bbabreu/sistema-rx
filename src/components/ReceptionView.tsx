import { useEffect, useState, type FormEvent } from 'react';
import {
  Search,
  CheckCircle2,
  AlertTriangle,
  Ban,
  UserX,
  Activity,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCpf, normalizeCpf } from '../domain/cpf';
import {
  formatCompetence,
  formatCurrencyCents,
  formatDateBr,
  type AuthorizationEvaluationResult,
} from '../domain/rules';
import { StatusBadge } from './ui/StatusBadge';
import { ConfirmDialog } from './ui/ConfirmDialog';

interface LookupResponse {
  found: boolean;
  queryId: number;
  personType?: 'TITULAR' | 'DEPENDENTE';
  personId?: number;
  fullName?: string;
  cpf: string;
  birthDate?: string;
  relationship?: string;
  personStatus?: 'ATIVO' | 'INATIVO';
  titularId?: number;
  titularName?: string;
  titularCpf?: string;
  titularStatus?: 'ATIVO' | 'INATIVO';
  activeDependentsCount?: number;
  toleranceConfigDays?: number;
  evaluation: AuthorizationEvaluationResult;
}

export function ReceptionView({
  onNotify,
}: {
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [cpfInput, setCpfInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<LookupResponse | null>(null);
  const [usageNotes, setUsageNotes] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [usageRegisteredId, setUsageRegisteredId] = useState<number | null>(null);
  const [demoSamples, setDemoSamples] = useState<
    Array<{ label: string; cpf: string; tag: string }>
  >([]);

  useEffect(() => {
    // Load clearly labeled demo examples if present so staff/evaluators can test scenarios quickly
    Promise.all([
      apiRequest<{ patients: any[] }>('/patients').catch(() => ({ patients: [] })),
      apiRequest<{ dependents: any[] }>('/dependents').catch(() => ({ dependents: [] })),
    ]).then(([pRes, dRes]) => {
      const demos = (pRes.patients || []).filter((p) => p.is_demo === 1);
      const depDemos = (dRes.dependents || []).filter((d) => d.is_demo === 1);
      const samples: Array<{ label: string; cpf: string; tag: string }> = [];
      for (const p of demos.slice(0, 4)) {
        samples.push({
          label: p.full_name.replace('[Exemplo] ', ''),
          cpf: p.cpf,
          tag:
            p.authorization?.resultCode === 'AUTORIZADO_PAGO'
              ? 'Pago'
              : p.authorization?.resultCode === 'AUTORIZADO_TOLERANCIA'
              ? 'Tolerância'
              : p.status === 'INATIVO'
              ? 'Inativo'
              : 'Bloqueado',
        });
      }
      if (depDemos.length > 0) {
        samples.push({
          label: `${depDemos[0].full_name.replace('[Exemplo] ', '')} (Dep.)`,
          cpf: depDemos[0].cpf,
          tag: 'Dependente',
        });
      }
      setDemoSamples(samples);
    });
  }, []);

  async function executeLookup(rawCpf: string) {
    const clean = normalizeCpf(rawCpf);
    if (clean.length !== 11) {
      onNotify('error', 'Informe os 11 dígitos do CPF para consultar.');
      return;
    }

    setLoading(true);
    setUsageRegisteredId(null);
    setUsageNotes('');
    try {
      const res = await apiRequest<LookupResponse>('/reception/lookup-cpf', {
        method: 'POST',
        body: JSON.stringify({ cpf: clean }),
      });
      setResult(res);
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao consultar CPF.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    executeLookup(cpfInput);
  }

  async function handleConfirmUsage() {
    if (!result?.found || !result.personType || !result.personId) return;
    setConfirmOpen(false);
    setRegistering(true);
    try {
      const res = await apiRequest<{ usage: { id: number } }>('/reception/register-usage', {
        method: 'POST',
        body: JSON.stringify({
          personType: result.personType,
          personId: result.personId,
          queryId: result.queryId,
          notes: usageNotes,
        }),
      });
      setUsageRegisteredId(res.usage.id);
      onNotify('success', `Utilização de Raio-X #${res.usage.id} registrada com sucesso.`);
    } catch (err: any) {
      onNotify('error', err.message || 'Não foi possível registrar a utilização.');
      // Re-run lookup to reflect any status change
      await executeLookup(result.cpf);
    } finally {
      setRegistering(false);
    }
  }

  const evalRes = result?.evaluation;

  const bannerStyles =
    evalRes?.badgeColor === 'green'
      ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
      : evalRes?.badgeColor === 'yellow'
      ? 'bg-amber-50 border-amber-300 text-amber-950'
      : evalRes?.badgeColor === 'red'
      ? 'bg-red-50 border-red-300 text-red-950'
      : 'bg-slate-100 border-slate-300 text-slate-900';

  const BannerIcon =
    evalRes?.badgeColor === 'green'
      ? CheckCircle2
      : evalRes?.badgeColor === 'yellow'
      ? AlertTriangle
      : evalRes?.badgeColor === 'red'
      ? Ban
      : UserX;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">
          Consulta de Autorização por CPF — Recepção Raio-X
        </h2>
        <p className="text-sm text-slate-500 mt-0.5">
          Verificação em tempo real no servidor da adimplência do titular, prazo de tolerância e liberação de dependentes.
        </p>
      </div>

      {/* Search Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="flex-1">
            <label htmlFor="reception-cpf-input" className="block text-xs font-medium text-slate-700 mb-1.5">
              CPF do Paciente ou Dependente
            </label>
            <input
              id="reception-cpf-input"
              type="text"
              inputMode="numeric"
              value={cpfInput}
              onChange={(e) => setCpfInput(formatCpf(e.target.value))}
              placeholder="000.000.000-00"
              className="w-full px-4 py-3 text-lg font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              autoFocus
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              disabled={loading}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 bg-blue-800 hover:bg-blue-900 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap"
            >
              <Search className="w-4 h-4" />
              {loading ? 'Consultando...' : 'Consultar Autorização'}
            </button>
          </div>
        </form>

        {demoSamples.length > 0 && (
          <div className="mt-4 pt-4 border-t border-slate-100">
            <p className="text-xs text-slate-500 mb-2">
              Exemplos de Demonstração para teste rápido:
            </p>
            <div className="flex flex-wrap gap-2">
              {demoSamples.map((s) => (
                <button
                  key={s.cpf}
                  type="button"
                  onClick={() => {
                    const formatted = formatCpf(s.cpf);
                    setCpfInput(formatted);
                    executeLookup(s.cpf);
                  }}
                  className="px-2.5 py-1.5 text-xs bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md text-slate-700 transition-colors"
                >
                  <span className="font-medium">{s.label}</span>{' '}
                  <span className="text-slate-400">·</span>{' '}
                  <span className="font-mono text-slate-600">{s.tag}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Result Display */}
      {result && evalRes && (
        <div className="space-y-4">
          <div className={`border-2 rounded-xl p-6 ${bannerStyles}`} data-testid="cpf-result-banner">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <BannerIcon className="w-8 h-8 shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-lg font-bold tracking-tight">{evalRes.headline}</h3>
                  <p className="text-sm mt-1 leading-relaxed">{evalRes.message}</p>
                  {evalRes.resultCode === 'AUTORIZADO_TOLERANCIA' && (
                    <p className="mt-2 text-sm font-semibold font-mono tabular-nums">
                      Dias em atraso: {evalRes.daysOverdue} · Dias de tolerância restantes:{' '}
                      {evalRes.toleranceDaysRemaining} (bloqueio em {formatDateBr(evalRes.blockDate)})
                    </p>
                  )}
                  {!evalRes.authorized && evalRes.blockReason && (
                    <p className="mt-2 text-xs font-medium opacity-90">
                      Motivo: {evalRes.blockReason}
                    </p>
                  )}
                </div>
              </div>

              <div className="shrink-0">
                <StatusBadge
                  color={evalRes.badgeColor}
                  label={evalRes.authorized ? 'AUTORIZADO' : 'BLOQUEADO'}
                />
              </div>
            </div>
          </div>

          {result.found && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                <div>
                  <span className="text-xs text-slate-500 block">Nome Completo</span>
                  <span className="text-sm font-semibold text-slate-900">{result.fullName}</span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">CPF</span>
                  <span className="text-sm font-mono tabular-nums text-slate-900">
                    {formatCpf(result.cpf)}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">Data de Nascimento</span>
                  <span className="text-sm font-mono tabular-nums text-slate-900">
                    {formatDateBr(result.birthDate)}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">Tipo de Cadastro</span>
                  <span className="text-sm font-medium text-slate-900">
                    {result.personType === 'TITULAR'
                      ? 'Paciente Titular'
                      : `Dependente (${result.relationship || 'Vínculo familiar'})`}
                  </span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">Titular Responsável</span>
                  <span className="text-sm font-medium text-slate-900">{result.titularName}</span>
                </div>
                <div>
                  <span className="text-xs text-slate-500 block">Situação Cadastral</span>
                  <div className="mt-0.5">
                    <StatusBadge
                      color={result.personStatus === 'ATIVO' ? 'green' : 'gray'}
                      label={result.personStatus === 'ATIVO' ? 'Cadastro Ativo' : 'Cadastro Inativo'}
                    />
                  </div>
                </div>
              </div>

              <div className="pt-5 border-t border-slate-200">
                <h4 className="text-sm font-semibold text-slate-900 mb-3">
                  Situação da Mensalidade Referente
                </h4>
                {evalRes.relevantBilling ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                    <div>
                      <span className="text-xs text-slate-500 block">Competência</span>
                      <span className="text-sm font-mono tabular-nums font-medium text-slate-900">
                        {formatCompetence(
                          evalRes.relevantBilling.competenceMonth,
                          evalRes.relevantBilling.competenceYear
                        )}
                      </span>
                    </div>
                    <div>
                      <span className="text-xs text-slate-500 block">Valor</span>
                      <span className="text-sm font-mono tabular-nums font-medium text-slate-900">
                        {formatCurrencyCents(evalRes.relevantBilling.amountCents)}
                      </span>
                    </div>
                    <div>
                      <span className="text-xs text-slate-500 block">Vencimento</span>
                      <span className="text-sm font-mono tabular-nums text-slate-900">
                        {formatDateBr(evalRes.relevantBilling.dueDate)}
                      </span>
                    </div>
                    <div>
                      <span className="text-xs text-slate-500 block">Data do Pagamento</span>
                      <span className="text-sm font-mono tabular-nums text-slate-900">
                        {formatDateBr(evalRes.relevantBilling.paidAt)}
                      </span>
                    </div>
                    <div>
                      <span className="text-xs text-slate-500 block">Forma de Pagamento</span>
                      <span className="text-sm text-slate-900">
                        {evalRes.relevantBilling.paymentMethod || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-xs text-slate-500 block">Tolerância Restante</span>
                      <span className="text-sm font-mono tabular-nums font-semibold text-slate-900">
                        {evalRes.toleranceDaysRemaining !== null
                          ? `${evalRes.toleranceDaysRemaining} dia(s)`
                          : '—'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">Nenhuma cobrança registrada para este titular.</p>
                )}
              </div>

              {/* Register Usage Action */}
              <div className="pt-5 border-t border-slate-200">
                {evalRes.authorized ? (
                  usageRegisteredId ? (
                    <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between gap-4">
                      <div className="flex items-center gap-2.5 text-emerald-900 text-sm font-medium">
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                        <span>
                          Utilização do Raio-X #{usageRegisteredId} registrada no histórico com sucesso.
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setCpfInput('');
                          setResult(null);
                          setUsageRegisteredId(null);
                        }}
                        className="px-3 py-1.5 text-xs font-medium bg-white border border-emerald-300 text-emerald-900 rounded-md hover:bg-emerald-100 whitespace-nowrap"
                      >
                        Nova Consulta
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
                      <div className="flex-1">
                        <label htmlFor="usage-notes" className="block text-xs font-medium text-slate-700 mb-1.5">
                          Observações do Exame / Atendimento (opcional)
                        </label>
                        <input
                          id="usage-notes"
                          type="text"
                          value={usageNotes}
                          onChange={(e) => setUsageNotes(e.target.value)}
                          placeholder="Ex.: Raio-X de Tórax PA/Perfil"
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={registering}
                        onClick={() => setConfirmOpen(true)}
                        className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap"
                      >
                        <Activity className="w-4 h-4" />
                        {registering ? 'Registrando...' : 'REGISTRAR UTILIZAÇÃO'}
                      </button>
                    </div>
                  )
                ) : (
                  <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-900 font-medium">
                    Registro de utilização indisponível: o sistema bloqueia automaticamente exames para cadastros bloqueados ou inativos.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Confirmar Utilização do Raio-X"
        description={`Confirma o registro da utilização do equipamento de Raio-X para ${result?.fullName || ''} (CPF ${formatCpf(result?.cpf || '')})? O sistema validará novamente a autorização no servidor.`}
        confirmLabel="Confirmar Utilização"
        onConfirm={handleConfirmUsage}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
