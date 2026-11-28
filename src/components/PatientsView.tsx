import { useEffect, useState, type FormEvent } from 'react';
import {
  Search,
  Plus,
  Edit3,
  Users,
  DollarSign,
  Activity,
  ArrowLeft,
  ArrowRightLeft,
  UserCheck,
  UserMinus,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCpf, isValidCpf } from '../domain/cpf';
import { formatCompetence, formatCurrencyCents, formatDateBr } from '../domain/rules';
import { StatusBadge } from './ui/StatusBadge';
import { ConfirmDialog } from './ui/ConfirmDialog';

export function PatientsView({
  userRole,
  onNotify,
}: {
  userRole: 'ADMINISTRADOR' | 'ATENDENTE' | 'FINANCEIRO';
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [patients, setPatients] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [authFilter, setAuthFilter] = useState('ALL');

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<any | null>(null);
  const [activeTab, setActiveTab] = useState<'dados' | 'dependentes' | 'financeiro' | 'raiox'>('dados');

  // Patient Modal
  const [showPatientModal, setShowPatientModal] = useState(false);
  const [editingPatient, setEditingPatient] = useState<any | null>(null);
  const [patientForm, setPatientForm] = useState({
    full_name: '',
    cpf: '',
    birth_date: '',
    gender: 'Feminino',
    phone: '',
    email: '',
    cep: '',
    address: '',
    number: '',
    complement: '',
    neighborhood: '',
    city: '',
    state: '',
    status: 'ATIVO',
    monthly_amount_cents: 15000,
    due_day: 10,
    notes: '',
  });

  // Dependent Modal
  const [showDepModal, setShowDepModal] = useState(false);
  const [editingDep, setEditingDep] = useState<any | null>(null);
  const [depForm, setDepForm] = useState({
    full_name: '',
    cpf: '',
    birth_date: '',
    gender: 'Feminino',
    relationship: 'Filho(a)',
    phone: '',
    email: '',
    status: 'ATIVO',
  });

  // Transfer Dependent Modal
  const [transferDep, setTransferDep] = useState<any | null>(null);
  const [transferTargetId, setTransferTargetId] = useState('');
  const [transferReason, setTransferReason] = useState('');

  // Confirm Inactivate/Activate
  const [confirmStatusTarget, setConfirmStatusTarget] = useState<any | null>(null);

  const canEdit = userRole === 'ADMINISTRADOR' || userRole === 'FINANCEIRO';

  async function loadPatients() {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        search,
        status: statusFilter,
        blocked: authFilter,
      });
      const res = await apiRequest<{ patients: any[] }>(`/patients?${qs.toString()}`);
      setPatients(res.patients);
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao carregar pacientes.');
    } finally {
      setLoading(false);
    }
  }

  async function loadDetail(id: number) {
    try {
      const res = await apiRequest(`/patients/${id}`);
      setDetail(res);
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao carregar detalhes do paciente.');
    }
  }

  useEffect(() => {
    loadPatients();
  }, [statusFilter, authFilter]);

  useEffect(() => {
    if (selectedId) loadDetail(selectedId);
  }, [selectedId]);

  function openNewPatient() {
    setEditingPatient(null);
    setPatientForm({
      full_name: '',
      cpf: '',
      birth_date: '',
      gender: 'Feminino',
      phone: '',
      email: '',
      cep: '',
      address: '',
      number: '',
      complement: '',
      neighborhood: '',
      city: '',
      state: '',
      status: 'ATIVO',
      monthly_amount_cents: 15000,
      due_day: 10,
      notes: '',
    });
    setShowPatientModal(true);
  }

  function openEditPatient(p: any) {
    setEditingPatient(p);
    setPatientForm({
      full_name: p.full_name || '',
      cpf: formatCpf(p.cpf || ''),
      birth_date: p.birth_date || '',
      gender: p.gender || 'Feminino',
      phone: p.phone || '',
      email: p.email || '',
      cep: p.cep || '',
      address: p.address || '',
      number: p.number || '',
      complement: p.complement || '',
      neighborhood: p.neighborhood || '',
      city: p.city || '',
      state: p.state || '',
      status: p.status || 'ATIVO',
      monthly_amount_cents: p.monthly_amount_cents || 15000,
      due_day: p.due_day || 10,
      notes: p.notes || '',
    });
    setShowPatientModal(true);
  }

  async function handleSavePatient(e: FormEvent) {
    e.preventDefault();
    if (!isValidCpf(patientForm.cpf)) {
      onNotify('error', 'CPF inválido. Informe um CPF válido com 11 dígitos.');
      return;
    }
    try {
      if (editingPatient) {
        await apiRequest(`/patients/${editingPatient.id}`, {
          method: 'PUT',
          body: JSON.stringify(patientForm),
        });
        onNotify('success', 'Cadastro do titular atualizado com sucesso.');
      } else {
        await apiRequest('/patients', {
          method: 'POST',
          body: JSON.stringify(patientForm),
        });
        onNotify('success', 'Paciente titular cadastrado com sucesso.');
      }
      setShowPatientModal(false);
      await loadPatients();
      if (selectedId) await loadDetail(selectedId);
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao salvar paciente.');
    }
  }

  async function handleTogglePatientStatus() {
    if (!confirmStatusTarget) return;
    const nextStatus = confirmStatusTarget.status === 'ATIVO' ? 'INATIVO' : 'ATIVO';
    try {
      await apiRequest(`/patients/${confirmStatusTarget.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      onNotify(
        'success',
        `Paciente ${nextStatus === 'INATIVO' ? 'inativado' : 'reativado'} preservando todo o histórico.`
      );
      setConfirmStatusTarget(null);
      await loadPatients();
      if (selectedId) await loadDetail(selectedId);
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao alterar status.');
    }
  }

  async function handleSaveDependent(e: FormEvent) {
    e.preventDefault();
    if (!selectedId) return;
    if (!isValidCpf(depForm.cpf)) {
      onNotify('error', 'CPF do dependente inválido.');
      return;
    }
    try {
      if (editingDep) {
        await apiRequest(`/dependents/${editingDep.id}`, {
          method: 'PUT',
          body: JSON.stringify(depForm),
        });
        onNotify('success', 'Dependente atualizado com sucesso.');
      } else {
        await apiRequest('/dependents', {
          method: 'POST',
          body: JSON.stringify({ ...depForm, titular_id: selectedId }),
        });
        onNotify('success', 'Dependente vinculado ao titular com sucesso.');
      }
      setShowDepModal(false);
      await loadDetail(selectedId);
      await loadPatients();
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao salvar dependente.');
    }
  }

  async function handleToggleDependentStatus(dep: any) {
    const nextStatus = dep.status === 'ATIVO' ? 'INATIVO' : 'ATIVO';
    try {
      await apiRequest(`/dependents/${dep.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      onNotify('success', `Dependente marcado como ${nextStatus}.`);
      if (selectedId) await loadDetail(selectedId);
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao alterar dependente.');
    }
  }

  async function handleTransferDependent(e: FormEvent) {
    e.preventDefault();
    if (!transferDep) return;
    try {
      await apiRequest(`/dependents/${transferDep.id}/transfer`, {
        method: 'POST',
        body: JSON.stringify({
          new_titular_id: Number(transferTargetId),
          reason: transferReason,
        }),
      });
      onNotify('success', 'Dependente transferido com registro de auditoria.');
      setTransferDep(null);
      setTransferTargetId('');
      setTransferReason('');
      if (selectedId) await loadDetail(selectedId);
      await loadPatients();
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao transferir dependente.');
    }
  }

  function renderAuthBadge(auth: any) {
    if (!auth) return null;
    const label =
      auth.resultCode === 'AUTORIZADO_PAGO'
        ? 'Autorizado (Pago)'
        : auth.resultCode === 'AUTORIZADO_NO_PRAZO'
        ? 'Autorizado (No prazo)'
        : auth.resultCode === 'AUTORIZADO_TOLERANCIA'
        ? `Tolerância (${auth.toleranceDaysRemaining}d rest.)`
        : auth.resultCode === 'CADASTRO_INATIVO'
        ? 'Inativo'
        : 'Bloqueado';
    return <StatusBadge color={auth.badgeColor} label={label} />;
  }

  // DETAIL VIEW
  if (selectedId && detail) {
    const p = detail.patient;
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedId(null);
                setDetail(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Voltar à lista
            </button>
            <div>
              <h2 className="text-lg font-bold text-slate-900">{p.full_name}</h2>
              <p className="text-xs text-slate-500 font-mono">
                CPF: {formatCpf(p.cpf)} · Vencimento dia {p.due_day || 10} ·{' '}
                {formatCurrencyCents(p.monthly_amount_cents || 15000)}/mês
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {renderAuthBadge(p.authorization)}
            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => openEditPatient(p)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Editar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmStatusTarget(p)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                >
                  {p.status === 'ATIVO' ? (
                    <>
                      <UserMinus className="w-3.5 h-3.5 text-red-600" />
                      Inativar
                    </>
                  ) : (
                    <>
                      <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                      Reativar
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit overflow-x-auto max-w-full">
          {[
            { id: 'dados', label: 'Dados Gerais' },
            { id: 'dependentes', label: `DEPENDENTES (${detail.dependents.length})` },
            { id: 'financeiro', label: `Histórico Financeiro (${detail.billings.length})` },
            { id: 'raiox', label: `Utilizações Raio-X (${detail.xrayUsages.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === 'dados' && (
          <div className="bg-white border border-slate-200 rounded-xl p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 text-sm">
            <div>
              <span className="text-xs text-slate-500 block">Data de Nascimento</span>
              <span className="font-mono">{formatDateBr(p.birth_date)}</span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Sexo</span>
              <span>{p.gender}</span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Telefone</span>
              <span className="font-mono">{p.phone}</span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">E-mail</span>
              <span>{p.email || '—'}</span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Endereço Completo</span>
              <span>
                {p.address ? `${p.address}, ${p.number || 's/n'} ${p.complement || ''}` : '—'}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Bairro / Cidade / UF</span>
              <span>
                {[p.neighborhood, p.city, p.state].filter(Boolean).join(' · ') || '—'}
              </span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">CEP</span>
              <span className="font-mono">{p.cep || '—'}</span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Data de Cadastro</span>
              <span className="font-mono">{formatDateBr(p.created_at)}</span>
            </div>
            <div>
              <span className="text-xs text-slate-500 block">Observações</span>
              <span>{p.notes || '—'}</span>
            </div>
          </div>
        )}

        {activeTab === 'dependentes' && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Dependentes Vinculados ao Titular
                </h3>
                <p className="text-xs text-slate-500">
                  Dependentes utilizam a mesma cobertura financeira do titular (sem cobrança individual).
                </p>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingDep(null);
                    setDepForm({
                      full_name: '',
                      cpf: '',
                      birth_date: '',
                      gender: 'Feminino',
                      relationship: 'Filho(a)',
                      phone: '',
                      email: '',
                      status: 'ATIVO',
                    });
                    setShowDepModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-blue-800 hover:bg-blue-900 text-white rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar Dependente
                </button>
              )}
            </div>

            {detail.dependents.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">
                Nenhum dependente vinculado a este titular.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-2 pr-3 font-medium">Nome</th>
                      <th className="py-2 px-3 font-medium">CPF</th>
                      <th className="py-2 px-3 font-medium">Parentesco</th>
                      <th className="py-2 px-3 font-medium">Nascimento</th>
                      <th className="py-2 px-3 font-medium">Status</th>
                      <th className="py-2 px-3 font-medium">Acesso Raio-X</th>
                      {canEdit && <th className="py-2 pl-3 font-medium text-right">Ações</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {detail.dependents.map((d: any) => {
                      const depAuthorized = d.status === 'ATIVO' && p.authorization?.authorized;
                      return (
                        <tr key={d.id} className="hover:bg-slate-50">
                          <td className="py-2.5 pr-3 font-medium text-slate-900">{d.full_name}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700">
                            {formatCpf(d.cpf)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700">{d.relationship}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600">
                            {formatDateBr(d.birth_date)}
                          </td>
                          <td className="py-2.5 px-3">
                            <StatusBadge
                              color={d.status === 'ATIVO' ? 'green' : 'gray'}
                              label={d.status}
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <StatusBadge
                              color={
                                d.status !== 'ATIVO'
                                  ? 'gray'
                                  : depAuthorized
                                  ? p.authorization?.badgeColor || 'green'
                                  : 'red'
                              }
                              label={
                                d.status !== 'ATIVO'
                                  ? 'Inativo'
                                  : depAuthorized
                                  ? 'Liberado'
                                  : 'Bloqueado (Titular)'
                              }
                            />
                          </td>
                          {canEdit && (
                            <td className="py-2.5 pl-3 text-right space-x-2 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingDep(d);
                                  setDepForm({
                                    full_name: d.full_name,
                                    cpf: formatCpf(d.cpf),
                                    birth_date: d.birth_date,
                                    gender: d.gender,
                                    relationship: d.relationship,
                                    phone: d.phone || '',
                                    email: d.email || '',
                                    status: d.status,
                                  });
                                  setShowDepModal(true);
                                }}
                                className="text-xs text-blue-700 hover:underline"
                              >
                                Editar
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleDependentStatus(d)}
                                className="text-xs text-slate-600 hover:underline"
                              >
                                {d.status === 'ATIVO' ? 'Inativar' : 'Ativar'}
                              </button>
                              {userRole === 'ADMINISTRADOR' && (
                                <button
                                  type="button"
                                  onClick={() => setTransferDep(d)}
                                  className="inline-flex items-center gap-1 text-xs text-amber-700 hover:underline"
                                >
                                  <ArrowRightLeft className="w-3 h-3" />
                                  Transferir
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === 'financeiro' && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Mensalidades e Pagamentos por Competência
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500">
                    <th className="py-2 pr-3 font-medium">Competência</th>
                    <th className="py-2 px-3 font-medium">Boleto / Ref.</th>
                    <th className="py-2 px-3 font-medium">Vencimento</th>
                    <th className="py-2 px-3 font-medium">Pagamento</th>
                    <th className="py-2 px-3 font-medium">Forma</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                    <th className="py-2 pl-3 font-medium text-right">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detail.billings.map((b: any) => (
                    <tr key={b.id}>
                      <td className="py-2.5 pr-3 font-mono tabular-nums font-medium">
                        {formatCompetence(b.competence_month, b.competence_year)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-600">
                        {b.boleto_id || '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums">
                        {formatDateBr(b.due_date)}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums">
                        {formatDateBr(b.paid_at)}
                      </td>
                      <td className="py-2.5 px-3">{b.payment_method || '—'}</td>
                      <td className="py-2.5 px-3">
                        <StatusBadge
                          color={
                            b.status === 'PAGO'
                              ? 'green'
                              : b.status === 'VENCIDO'
                              ? 'red'
                              : b.status === 'CANCELADO'
                              ? 'gray'
                              : 'yellow'
                          }
                          label={b.status}
                        />
                      </td>
                      <td className="py-2.5 pl-3 font-mono tabular-nums text-right font-medium">
                        {formatCurrencyCents(b.amount_cents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeTab === 'raiox' && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">
              Histórico de Utilizações do Raio-X (Titular e Dependentes)
            </h3>
            {detail.xrayUsages.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">Nenhuma utilização registrada.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs text-slate-500">
                      <th className="py-2 pr-3 font-medium">Data/Hora</th>
                      <th className="py-2 px-3 font-medium">Pessoa</th>
                      <th className="py-2 px-3 font-medium">Vínculo</th>
                      <th className="py-2 px-3 font-medium">Competência</th>
                      <th className="py-2 px-3 font-medium">Responsável</th>
                      <th className="py-2 pl-3 font-medium">Observações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {detail.xrayUsages.map((u: any) => (
                      <tr key={u.id}>
                        <td className="py-2.5 pr-3 font-mono text-xs tabular-nums">
                          {new Date(u.used_at).toLocaleString('pt-BR')}
                        </td>
                        <td className="py-2.5 px-3 font-medium">{u.person_name}</td>
                        <td className="py-2.5 px-3 text-xs">{u.person_type}</td>
                        <td className="py-2.5 px-3 font-mono tabular-nums">
                          {formatCompetence(u.competence_month, u.competence_year)}
                        </td>
                        <td className="py-2.5 px-3 text-xs">{u.responsible_user_name}</td>
                        <td className="py-2.5 pl-3 text-xs text-slate-600">{u.notes || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Dependent Create/Edit Modal */}
        {showDepModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true">
            <form
              onSubmit={handleSaveDependent}
              className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <h3 className="text-base font-bold text-slate-900">
                {editingDep ? 'Editar Dependente' : 'Novo Dependente'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nome Completo *</label>
                  <input
                    required
                    value={depForm.full_name}
                    onChange={(e) => setDepForm({ ...depForm, full_name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">CPF *</label>
                  <input
                    required
                    value={depForm.cpf}
                    onChange={(e) => setDepForm({ ...depForm, cpf: formatCpf(e.target.value) })}
                    placeholder="000.000.000-00"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nascimento *</label>
                  <input
                    type="date"
                    required
                    value={depForm.birth_date}
                    onChange={(e) => setDepForm({ ...depForm, birth_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Sexo *</label>
                  <select
                    value={depForm.gender}
                    onChange={(e) => setDepForm({ ...depForm, gender: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="Feminino">Feminino</option>
                    <option value="Masculino">Masculino</option>
                    <option value="Outro">Outro</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Parentesco *</label>
                  <select
                    value={depForm.relationship}
                    onChange={(e) => setDepForm({ ...depForm, relationship: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="Cônjuge">Cônjuge</option>
                    <option value="Filho(a)">Filho(a)</option>
                    <option value="Pai/Mãe">Pai/Mãe</option>
                    <option value="Outro">Outro</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Telefone</label>
                  <input
                    value={depForm.phone}
                    onChange={(e) => setDepForm({ ...depForm, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">E-mail (opcional)</label>
                  <input
                    type="email"
                    value={depForm.email}
                    onChange={(e) => setDepForm({ ...depForm, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowDepModal(false)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium bg-blue-800 text-white rounded-lg"
                >
                  Salvar Dependente
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Transfer Modal */}
        {transferDep && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true">
            <form
              onSubmit={handleTransferDependent}
              className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4"
            >
              <h3 className="text-base font-bold text-slate-900">
                Transferir Dependente ({transferDep.full_name})
              </h3>
              <p className="text-xs text-slate-600">
                Operação restrita à administração. O novo vínculo financeiro será registrado na auditoria.
              </p>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Novo Titular *</label>
                <select
                  required
                  value={transferTargetId}
                  onChange={(e) => setTransferTargetId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="">Selecione...</option>
                  {patients
                    .filter((item) => item.id !== selectedId && item.status === 'ATIVO')
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.full_name} ({formatCpf(item.cpf)})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Motivo da Transferência *</label>
                <input
                  required
                  value={transferReason}
                  onChange={(e) => setTransferReason(e.target.value)}
                  placeholder="Ex.: Alteração de responsável familiar"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTransferDep(null)}
                  className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium bg-amber-600 text-white rounded-lg"
                >
                  Confirmar Transferência
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  // LIST VIEW
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Pacientes Titulares e Dependentes</h2>
          <p className="text-sm text-slate-500">
            Cadastre titulares, gerencie dependentes e acompanhe a situação de acesso ao Raio-X.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={openNewPatient}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-blue-800 hover:bg-blue-900 text-white rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Novo Paciente Titular
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadPatients();
          }}
          className="flex-1 flex gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Pesquisar por nome ou CPF..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 text-xs font-medium bg-slate-800 text-white rounded-lg hover:bg-slate-900"
          >
            Buscar
          </button>
        </form>

        <div className="flex flex-wrap gap-2">
          <select
            aria-label="Filtrar por situação cadastral"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white"
          >
            <option value="ALL">Todos os cadastros</option>
            <option value="ATIVO">Ativos</option>
            <option value="INATIVO">Inativos</option>
          </select>

          <select
            aria-label="Filtrar por autorização"
            value={authFilter}
            onChange={(e) => setAuthFilter(e.target.value)}
            className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white"
          >
            <option value="ALL">Todas as autorizações</option>
            <option value="AUTHORIZED">Autorizados</option>
            <option value="TOLERANCE">Em tolerância</option>
            <option value="BLOCKED">Bloqueados</option>
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Carregando pacientes...</div>
        ) : patients.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Nenhum paciente encontrado para os filtros aplicados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">Titular</th>
                  <th className="py-3 px-3 font-medium">CPF</th>
                  <th className="py-3 px-3 font-medium">Telefone</th>
                  <th className="py-3 px-3 font-medium text-center">Dependentes</th>
                  <th className="py-3 px-3 font-medium">Mensalidade</th>
                  <th className="py-3 px-3 font-medium">Situação Raio-X</th>
                  <th className="py-3 px-4 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {patients.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(p.id);
                          setActiveTab('dados');
                        }}
                        className="font-medium text-slate-900 hover:text-blue-700 text-left"
                      >
                        {p.full_name}
                      </button>
                      <span className="block text-xs text-slate-500">{p.city || '—'}</span>
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-700">
                      {formatCpf(p.cpf)}
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-slate-600">{p.phone}</td>
                    <td className="py-3 px-3 text-center font-mono tabular-nums">
                      {p.active_dependents_count || 0}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-700">
                      {formatCurrencyCents(p.monthly_amount_cents || 15000)}
                    </td>
                    <td className="py-3 px-3">{renderAuthBadge(p.authorization)}</td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(p.id);
                          setActiveTab('dependentes');
                        }}
                        className="text-xs font-medium text-blue-700 hover:underline"
                      >
                        Gerenciar
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => openEditPatient(p)}
                          className="text-xs font-medium text-slate-600 hover:underline"
                        >
                          Editar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Patient Create/Edit Modal */}
      {showPatientModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleSavePatient}
            className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <h3 className="text-base font-bold text-slate-900">
              {editingPatient ? 'Editar Paciente Titular' : 'Cadastrar Paciente Titular'}
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Nome Completo *</label>
                <input
                  required
                  value={patientForm.full_name}
                  onChange={(e) => setPatientForm({ ...patientForm, full_name: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">CPF *</label>
                <input
                  required
                  value={patientForm.cpf}
                  onChange={(e) => setPatientForm({ ...patientForm, cpf: formatCpf(e.target.value) })}
                  placeholder="000.000.000-00"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Data de Nascimento *</label>
                <input
                  type="date"
                  required
                  value={patientForm.birth_date}
                  onChange={(e) => setPatientForm({ ...patientForm, birth_date: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Sexo *</label>
                <select
                  value={patientForm.gender}
                  onChange={(e) => setPatientForm({ ...patientForm, gender: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="Feminino">Feminino</option>
                  <option value="Masculino">Masculino</option>
                  <option value="Outro">Outro</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Telefone *</label>
                <input
                  required
                  value={patientForm.phone}
                  onChange={(e) => setPatientForm({ ...patientForm, phone: e.target.value })}
                  placeholder="(11) 99999-9999"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">E-mail</label>
                <input
                  type="email"
                  value={patientForm.email}
                  onChange={(e) => setPatientForm({ ...patientForm, email: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">CEP</label>
                <input
                  value={patientForm.cep}
                  onChange={(e) => setPatientForm({ ...patientForm, cep: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Estado (UF)</label>
                <input
                  maxLength={2}
                  value={patientForm.state}
                  onChange={(e) => setPatientForm({ ...patientForm, state: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Endereço</label>
                <input
                  value={patientForm.address}
                  onChange={(e) => setPatientForm({ ...patientForm, address: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Número</label>
                <input
                  value={patientForm.number}
                  onChange={(e) => setPatientForm({ ...patientForm, number: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Complemento</label>
                <input
                  value={patientForm.complement}
                  onChange={(e) => setPatientForm({ ...patientForm, complement: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Bairro</label>
                <input
                  value={patientForm.neighborhood}
                  onChange={(e) => setPatientForm({ ...patientForm, neighborhood: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Cidade</label>
                <input
                  value={patientForm.city}
                  onChange={(e) => setPatientForm({ ...patientForm, city: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Mensalidade (R$)</label>
                <input
                  type="number"
                  step="0.01"
                  value={(patientForm.monthly_amount_cents / 100).toFixed(2)}
                  onChange={(e) =>
                    setPatientForm({
                      ...patientForm,
                      monthly_amount_cents: Math.round(Number(e.target.value) * 100),
                    })
                  }
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Dia de Vencimento</label>
                <input
                  type="number"
                  min={1}
                  max={28}
                  value={patientForm.due_day}
                  onChange={(e) => setPatientForm({ ...patientForm, due_day: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                <select
                  value={patientForm.status}
                  onChange={(e) => setPatientForm({ ...patientForm, status: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="ATIVO">ATIVO</option>
                  <option value="INATIVO">INATIVO</option>
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-700 mb-1">Observações</label>
                <textarea
                  rows={2}
                  value={patientForm.notes}
                  onChange={(e) => setPatientForm({ ...patientForm, notes: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowPatientModal(false)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium bg-blue-800 text-white rounded-lg"
              >
                Salvar Paciente
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmStatusTarget)}
        title={
          confirmStatusTarget?.status === 'ATIVO'
            ? 'Inativar Paciente Titular'
            : 'Reativar Paciente Titular'
        }
        description={
          confirmStatusTarget?.status === 'ATIVO'
            ? `Deseja inativar ${confirmStatusTarget?.full_name}? Nenhum pagamento ou histórico de Raio-X será excluído.`
            : `Deseja reativar o cadastro de ${confirmStatusTarget?.full_name}?`
        }
        variant={confirmStatusTarget?.status === 'ATIVO' ? 'danger' : 'primary'}
        confirmLabel={confirmStatusTarget?.status === 'ATIVO' ? 'Inativar Cadastro' : 'Reativar'}
        onConfirm={handleTogglePatientStatus}
        onCancel={() => setConfirmStatusTarget(null)}
      />
    </div>
  );
}
