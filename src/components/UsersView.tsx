import { useEffect, useState, type FormEvent } from 'react';
import { Plus, Edit3, Shield } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { StatusBadge } from './ui/StatusBadge';
import { ConfirmDialog } from './ui/ConfirmDialog';

export function UsersView({
  currentUserId,
  onNotify,
}: {
  currentUserId: number;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<any | null>(null);
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'ATENDENTE',
  });
  const [toggleTarget, setToggleTarget] = useState<any | null>(null);

  async function loadUsers() {
    setLoading(true);
    try {
      const res = await apiRequest<{ users: any[] }>('/users');
      setUsers(res.users);
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao carregar usuários.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadUsers();
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      if (editing) {
        await apiRequest(`/users/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
        onNotify('success', 'Usuário atualizado com sucesso.');
      } else {
        await apiRequest('/users', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        onNotify('success', 'Usuário cadastrado com sucesso.');
      }
      setShowModal(false);
      await loadUsers();
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao salvar usuário.');
    }
  }

  async function handleToggleActive() {
    if (!toggleTarget) return;
    try {
      await apiRequest(`/users/${toggleTarget.id}/toggle-active`, { method: 'PATCH' });
      onNotify('success', 'Status do usuário atualizado.');
      setToggleTarget(null);
      await loadUsers();
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao alterar status.');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Usuários e Controle de Permissões</h2>
          <p className="text-sm text-slate-500">
            Gerencie perfis de acesso: Administrador, Atendente (Recepção) e Financeiro.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditing(null);
            setForm({ name: '', email: '', password: '', role: 'ATENDENTE' });
            setShowModal(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-blue-800 hover:bg-blue-900 text-white rounded-lg"
        >
          <Plus className="w-4 h-4" />
          Novo Usuário
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Carregando usuários...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">Nome</th>
                  <th className="py-3 px-3 font-medium">E-mail</th>
                  <th className="py-3 px-3 font-medium">Perfil</th>
                  <th className="py-3 px-3 font-medium">Situação</th>
                  <th className="py-3 px-4 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-medium text-slate-900">{u.name}</td>
                    <td className="py-3 px-3 font-mono text-xs text-slate-600">{u.email}</td>
                    <td className="py-3 px-3">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-800">
                        <Shield className="w-3.5 h-3.5 text-blue-700" />
                        {u.role}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <StatusBadge
                        color={u.active === 1 ? 'green' : 'gray'}
                        label={u.active === 1 ? 'Ativo' : 'Desativado'}
                      />
                    </td>
                    <td className="py-3 px-4 text-right space-x-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(u);
                          setForm({ name: u.name, email: u.email, password: '', role: u.role });
                          setShowModal(true);
                        }}
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Editar
                      </button>
                      {u.id !== currentUserId && (
                        <button
                          type="button"
                          onClick={() => setToggleTarget(u)}
                          className="text-xs font-medium text-slate-600 hover:underline"
                        >
                          {u.active === 1 ? 'Desativar' : 'Ativar'}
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

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleSubmit}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-slate-900">
              {editing ? 'Editar Usuário' : 'Cadastrar Novo Usuário'}
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nome Completo *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">E-mail *</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                {editing ? 'Nova Senha (deixe em branco para manter)' : 'Senha (mínimo 6 caracteres) *'}
              </label>
              <input
                type="password"
                required={!editing}
                minLength={editing ? undefined : 6}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Perfil de Acesso *</label>
              <select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="ADMINISTRADOR">ADMINISTRADOR (Acesso completo)</option>
                <option value="ATENDENTE">ATENDENTE (Consulta CPF e Registro Raio-X)</option>
                <option value="FINANCEIRO">FINANCEIRO (Pacientes, Mensalidades, Pagamentos e Relatórios)</option>
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium bg-blue-800 text-white rounded-lg"
              >
                Salvar Usuário
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.active === 1 ? 'Desativar Usuário' : 'Ativar Usuário'}
        description={`Confirma alterar o status de acesso do usuário ${toggleTarget?.name}?`}
        variant={toggleTarget?.active === 1 ? 'danger' : 'primary'}
        onConfirm={handleToggleActive}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
}
