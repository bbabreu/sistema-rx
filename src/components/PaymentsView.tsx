import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { CreditCard, Upload, CheckCircle2, Paperclip } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatCpf } from '../domain/cpf';
import { formatCompetence, formatCurrencyCents, formatDateBr } from '../domain/rules';
import { ConfirmDialog } from './ui/ConfirmDialog';

export function PaymentsView({
  preselectedBilling,
  onClearPreselected,
  onNotify,
}: {
  preselectedBilling: any | null;
  onClearPreselected: () => void;
  onNotify: (type: 'success' | 'error', text: string) => void;
}) {
  const [payments, setPayments] = useState<any[]>([]);
  const [openBillings, setOpenBillings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [methodFilter, setMethodFilter] = useState('ALL');

  const [selectedBillingId, setSelectedBillingId] = useState<string>('');
  const [amountReais, setAmountReais] = useState('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState('PIX');
  const [transactionId, setTransactionId] = useState('');
  const [receiptData, setReceiptData] = useState<string | null>(null);
  const [receiptFilename, setReceiptFilename] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [confirmPay, setConfirmPay] = useState(false);

  async function loadData() {
    setLoading(true);
    try {
      const [payRes, billRes] = await Promise.all([
        apiRequest<{ payments: any[] }>(
          `/payments${methodFilter !== 'ALL' ? `?method=${methodFilter}` : ''}`
        ),
        apiRequest<{ billings: any[] }>('/billings'),
      ]);
      setPayments(payRes.payments);
      const unpaid = (billRes.billings || []).filter(
        (b) => b.status !== 'PAGO' && b.status !== 'CANCELADO'
      );
      setOpenBillings(unpaid);
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao carregar pagamentos.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [methodFilter]);

  useEffect(() => {
    if (preselectedBilling) {
      setSelectedBillingId(String(preselectedBilling.id));
      setAmountReais((preselectedBilling.amount_cents / 100).toFixed(2));
    }
  }, [preselectedBilling]);

  function handleSelectBilling(idStr: string) {
    setSelectedBillingId(idStr);
    const found = openBillings.find((b) => String(b.id) === idStr);
    if (found) {
      setAmountReais((found.amount_cents / 100).toFixed(2));
    }
  }

  function handleReceiptUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      onNotify('error', 'O comprovante deve ter no máximo 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setReceiptData(String(reader.result));
      setReceiptFilename(file.name);
    };
    reader.readAsDataURL(file);
  }

  function handlePreSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedBillingId) {
      onNotify('error', 'Selecione a mensalidade a ser quitada.');
      return;
    }
    setConfirmPay(true);
  }

  async function handleConfirmPayment() {
    setConfirmPay(false);
    try {
      const res = await apiRequest<{ payment: any; evaluation: any }>('/payments', {
        method: 'POST',
        body: JSON.stringify({
          billing_id: Number(selectedBillingId),
          amount_cents: Math.round(Number(amountReais) * 100),
          payment_date: paymentDate,
          payment_method: paymentMethod,
          transaction_id: transactionId,
          receipt_data: receiptData,
          receipt_filename: receiptFilename,
          notes,
        }),
      });
      onNotify(
        'success',
        `Pagamento #${res.payment.id} confirmado! Titular e dependentes atualizados automaticamente.`
      );
      setSelectedBillingId('');
      setAmountReais('');
      setTransactionId('');
      setReceiptData(null);
      setReceiptFilename(null);
      setNotes('');
      onClearPreselected();
      await loadData();
    } catch (err: any) {
      onNotify('error', err.message || 'Erro ao registrar pagamento.');
    }
  }

  const chosenBilling = openBillings.find((b) => String(b.id) === selectedBillingId);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900">Registro e Histórico de Pagamentos</h2>
        <p className="text-sm text-slate-500">
          Confirme pagamentos realizados no estabelecimento ou via banco. A quitação libera titular e dependentes automaticamente.
        </p>
      </div>

      {/* Registration Form */}
      <form
        onSubmit={handlePreSubmit}
        className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <CreditCard className="w-4 h-4 text-blue-700" />
          <span>Registrar Novo Pagamento</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="pay-billing" className="block text-xs font-medium text-slate-700 mb-1">
              Mensalidade em Aberto (Titular e Competência) *
            </label>
            <select
              id="pay-billing"
              required
              value={selectedBillingId}
              onChange={(e) => handleSelectBilling(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="">Selecione uma cobrança pendente/vencida...</option>
              {openBillings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.patient_name} ({formatCpf(b.patient_cpf)}) —{' '}
                  {formatCompetence(b.competence_month, b.competence_year)} · Venc.{' '}
                  {formatDateBr(b.due_date)} · {formatCurrencyCents(b.amount_cents)} ({b.status})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="pay-amount" className="block text-xs font-medium text-slate-700 mb-1">
              Valor Recebido (R$) *
            </label>
            <input
              id="pay-amount"
              type="number"
              step="0.01"
              required
              value={amountReais}
              onChange={(e) => setAmountReais(e.target.value)}
              placeholder="150.00"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label htmlFor="pay-date" className="block text-xs font-medium text-slate-700 mb-1">
              Data do Pagamento *
            </label>
            <input
              id="pay-date"
              type="date"
              required
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label htmlFor="pay-method" className="block text-xs font-medium text-slate-700 mb-1">
              Forma de Pagamento *
            </label>
            <select
              id="pay-method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option value="PIX">PIX</option>
              <option value="DINHEIRO">Dinheiro</option>
              <option value="CARTAO_CREDITO">Cartão de Crédito</option>
              <option value="CARTAO_DEBITO">Cartão de Débito</option>
              <option value="BOLETO">Boleto Bancário</option>
              <option value="OUTROS">Outros</option>
            </select>
          </div>

          <div>
            <label htmlFor="pay-txn" className="block text-xs font-medium text-slate-700 mb-1">
              Identificação da Transação / NSU
            </label>
            <input
              id="pay-txn"
              type="text"
              value={transactionId}
              onChange={(e) => setTransactionId(e.target.value)}
              placeholder="Opcional"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Comprovante (Opcional, até 2MB)
            </label>
            <label className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-lg cursor-pointer hover:bg-slate-100">
              <Upload className="w-4 h-4 text-slate-500" />
              <span className="truncate">{receiptFilename || 'Anexar arquivo...'}</span>
              <input
                type="file"
                accept="image/*,.pdf"
                onChange={handleReceiptUpload}
                className="sr-only"
              />
            </label>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="pay-notes" className="block text-xs font-medium text-slate-700 mb-1">
              Observações
            </label>
            <input
              id="pay-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Pago na recepção da clínica"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" />
            Confirmar Pagamento
          </button>
        </div>
      </form>

      {/* Payments History */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900">Pagamentos Confirmados</h3>
          <select
            aria-label="Filtrar por forma de pagamento"
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            <option value="ALL">Todas as formas</option>
            <option value="PIX">PIX</option>
            <option value="DINHEIRO">Dinheiro</option>
            <option value="CARTAO_CREDITO">Cartão de Crédito</option>
            <option value="CARTAO_DEBITO">Cartão de Débito</option>
            <option value="BOLETO">Boleto Bancário</option>
            <option value="OUTROS">Outros</option>
          </select>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Carregando pagamentos...</div>
        ) : payments.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">Nenhum pagamento encontrado.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">Titular</th>
                  <th className="py-3 px-3 font-medium">Competência</th>
                  <th className="py-3 px-3 font-medium">Data</th>
                  <th className="py-3 px-3 font-medium">Forma</th>
                  <th className="py-3 px-3 font-medium">Responsável</th>
                  <th className="py-3 px-3 font-medium">Comprovante</th>
                  <th className="py-3 px-4 font-medium text-right">Valor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((py) => (
                  <tr key={py.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <span className="font-medium text-slate-900 block">{py.patient_name}</span>
                      <span className="text-xs font-mono text-slate-500">{formatCpf(py.patient_cpf)}</span>
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums">
                      {formatCompetence(py.competence_month, py.competence_year)}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums">
                      {formatDateBr(py.payment_date)}
                    </td>
                    <td className="py-3 px-3 text-slate-700">{py.payment_method}</td>
                    <td className="py-3 px-3 text-xs text-slate-600">{py.responsible_user_name}</td>
                    <td className="py-3 px-3 text-xs">
                      {py.receipt_data ? (
                        <a
                          href={py.receipt_data}
                          download={py.receipt_filename || `comprovante-${py.id}`}
                          className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                        >
                          <Paperclip className="w-3.5 h-3.5" />
                          {py.receipt_filename || 'Baixar'}
                        </a>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right font-semibold text-emerald-700">
                      {formatCurrencyCents(py.amount_cents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmPay}
        title="Confirmar Recebimento de Mensalidade"
        description={
          chosenBilling
            ? `Confirma o recebimento de R$ ${amountReais} (${paymentMethod}) para ${chosenBilling.patient_name} — competência ${formatCompetence(chosenBilling.competence_month, chosenBilling.competence_year)}?`
            : 'Confirmar recebimento?'
        }
        confirmLabel="Registrar Pagamento"
        onConfirm={handleConfirmPayment}
        onCancel={() => setConfirmPay(false)}
      />
    </div>
  );
}
