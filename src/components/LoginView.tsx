import { useState, type FormEvent } from 'react';
import { ShieldCheck, Lock, Mail, ArrowLeft, KeyRound } from 'lucide-react';
import { apiRequest } from '../lib/api';

export interface LoggedUser {
  id: number;
  name: string;
  email: string;
  role: 'ADMINISTRADOR' | 'ATENDENTE' | 'FINANCEIRO';
}

interface LoginViewProps {
  onLoginSuccess: (token: string, user: LoggedUser) => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export function LoginView({ onLoginSuccess, onNotify }: LoginViewProps) {
  const [mode, setMode] = useState<'login' | 'forgot' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [codeHint, setCodeHint] = useState<string | null>(null);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const data = await apiRequest<{ token: string; user: LoggedUser }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      onLoginSuccess(data.token, data.user);
      onNotify('success', `Bem-vindo(a), ${data.user.name}.`);
    } catch (err: any) {
      onNotify('error', err.message || 'Falha na autenticação.');
    } finally {
      setLoading(false);
    }
  }

  async function handleDemoLogin(demoEmail: string, demoPassword: string) {
    setEmail(demoEmail);
    setPassword(demoPassword);
    setLoading(true);
    try {
      const data = await apiRequest<{ token: string; user: LoggedUser }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: demoEmail, password: demoPassword }),
      });
      onLoginSuccess(data.token, data.user);
      onNotify('success', `Acesso iniciado como ${data.user.name}.`);
    } catch (err: any) {
      onNotify('error', err.message || 'Falha ao entrar.');
    } finally {
      setLoading(false);
    }
  }

  async function handleForgot(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string; recoveryCodePreview?: string }>(
        '/auth/forgot-password',
        {
          method: 'POST',
          body: JSON.stringify({ email }),
        }
      );
      setCodeHint(res.recoveryCodePreview || null);
      if (res.recoveryCodePreview) {
        setRecoveryCode(res.recoveryCodePreview);
      }
      onNotify('success', res.message);
      setMode('reset');
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao solicitar recuperação.');
    } finally {
      setLoading(false);
    }
  }

  async function handleReset(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string }>('/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email, token: recoveryCode, newPassword }),
      });
      onNotify('success', res.message);
      setMode('login');
      setPassword('');
      setNewPassword('');
      setCodeHint(null);
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao redefinir senha.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-10 px-4">
      <div className="max-w-md w-full mx-auto">
        <div className="flex items-center justify-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-lg bg-blue-800 text-white flex items-center justify-center">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">RadioControl</h1>
            <p className="text-xs text-slate-500">
              Gestão de Pacientes e Controle de Acesso ao Raio-X
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 shadow-sm">
          {mode === 'login' && (
            <>
              <h2 className="text-lg font-semibold text-slate-900">Acesso ao Sistema</h2>
              <p className="mt-1 text-sm text-slate-600">
                Entre com suas credenciais corporativas para acessar o painel.
              </p>

              <form onSubmit={handleLogin} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                    E-mail
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nome@clinica.com.br"
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Senha
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-password"
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => setMode('forgot')}
                    className="text-xs font-medium text-blue-700 hover:text-blue-900 hover:underline"
                  >
                    Esqueci minha senha
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-blue-800 hover:bg-blue-900 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors"
                >
                  {loading ? 'Autenticando...' : 'Entrar no Sistema'}
                </button>
              </form>

              <div className="mt-6 pt-5 border-t border-slate-200">
                <p className="text-xs font-medium text-slate-700 mb-2">
                  Perfis de Demonstração (Exemplos)
                </p>
                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleDemoLogin('admin@radiocontrol.com.br', 'Admin@2026')}
                    className="flex items-center justify-between px-3 py-2 text-left text-xs border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
                  >
                    <div>
                      <span className="font-semibold text-slate-900 block">Administrador</span>
                      <span className="text-slate-500 font-mono">admin@radiocontrol.com.br</span>
                    </div>
                    <span className="text-blue-700 font-medium whitespace-nowrap">Entrar</span>
                  </button>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleDemoLogin('recepcao@radiocontrol.com.br', 'Recepcao@2026')}
                    className="flex items-center justify-between px-3 py-2 text-left text-xs border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
                  >
                    <div>
                      <span className="font-semibold text-slate-900 block">Atendente (Recepção)</span>
                      <span className="text-slate-500 font-mono">recepcao@radiocontrol.com.br</span>
                    </div>
                    <span className="text-blue-700 font-medium whitespace-nowrap">Entrar</span>
                  </button>

                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleDemoLogin('financeiro@radiocontrol.com.br', 'Financeiro@2026')}
                    className="flex items-center justify-between px-3 py-2 text-left text-xs border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
                  >
                    <div>
                      <span className="font-semibold text-slate-900 block">Financeiro</span>
                      <span className="text-slate-500 font-mono">financeiro@radiocontrol.com.br</span>
                    </div>
                    <span className="text-blue-700 font-medium whitespace-nowrap">Entrar</span>
                  </button>
                </div>
              </div>
            </>
          )}

          {mode === 'forgot' && (
            <>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 mb-4"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Voltar para login
              </button>
              <h2 className="text-lg font-semibold text-slate-900">Recuperação de Senha</h2>
              <p className="mt-1 text-sm text-slate-600">
                Informe seu e-mail cadastrado para gerar um código temporário de redefinição.
              </p>

              <form onSubmit={handleForgot} className="mt-5 space-y-4">
                <div>
                  <label htmlFor="forgot-email" className="block text-xs font-medium text-slate-700 mb-1.5">
                    E-mail cadastrado
                  </label>
                  <input
                    id="forgot-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nome@clinica.com.br"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-blue-800 hover:bg-blue-900 text-white text-sm font-medium rounded-lg transition-colors"
                >
                  {loading ? 'Gerando código...' : 'Gerar Código de Recuperação'}
                </button>
              </form>
            </>
          )}

          {mode === 'reset' && (
            <>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 mb-4"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Voltar para login
              </button>
              <h2 className="text-lg font-semibold text-slate-900">Definir Nova Senha</h2>
              {codeHint && (
                <div className="mt-3 p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-900">
                  Código gerado para recuperação: <strong className="font-mono">{codeHint}</strong>
                </div>
              )}

              <form onSubmit={handleReset} className="mt-4 space-y-4">
                <div>
                  <label htmlFor="reset-code" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Código de Recuperação
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      id="reset-code"
                      type="text"
                      required
                      value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="reset-pass" className="block text-xs font-medium text-slate-700 mb-1.5">
                    Nova Senha (mínimo 6 caracteres)
                  </label>
                  <input
                    id="reset-pass"
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-blue-800 hover:bg-blue-900 text-white text-sm font-medium rounded-lg transition-colors"
                >
                  {loading ? 'Salvando...' : 'Atualizar Senha'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
