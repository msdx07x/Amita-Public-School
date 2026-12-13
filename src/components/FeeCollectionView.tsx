import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  FileDown,
  KeyRound,
  Lock,
  Printer,
  Search,
} from 'lucide-react';
import type { NavigationTab, PaymentRecord, StudentFeeSummary } from '../types/school';
import type { CollectFeeInput } from '../lib/db';
import { formatCurrency, formatDisplayDate, formatLocalDate, generateId } from '../lib/compat';
import { Modal } from './Modal';

interface FeeCollectionViewProps {
  studentSummaries: StudentFeeSummary[];
  payments: PaymentRecord[];
  preselectedStudentId: string | null;
  currencySymbol: string;
  hasCollectionPassword: boolean;
  onClearPreselected: () => void;
  onCollectFeeWithPassword: (
    input: CollectFeeInput,
    collectionPassword: string
  ) => Promise<PaymentRecord>;
  onDownloadStudentPdf: (summary: StudentFeeSummary) => void;
  onViewReceipt: (payment: PaymentRecord) => void;
  onNavigate: (tab: NavigationTab) => void;
}

export function FeeCollectionView({
  studentSummaries,
  payments,
  preselectedStudentId,
  currencySymbol,
  hasCollectionPassword,
  onClearPreselected,
  onCollectFeeWithPassword,
  onDownloadStudentPdf,
  onViewReceipt,
  onNavigate,
}: FeeCollectionViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(preselectedStudentId);
  const [amountInput, setAmountInput] = useState('');
  const [paymentDate, setPaymentDate] = useState(formatLocalDate());
  const [paymentMode, setPaymentMode] = useState<PaymentRecord['paymentMode']>('Cash');
  const [remarks, setRemarks] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateId('pay'));
  const [error, setError] = useState('');
  const [lastPayment, setLastPayment] = useState<PaymentRecord | null>(null);

  // Fee Collection Password Authorization Modal state
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [enteredPassword, setEnteredPassword] = useState('');
  const [showAuthPass, setShowAuthPass] = useState(false);
  const [authError, setAuthError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (preselectedStudentId) {
      setSelectedStudentId(preselectedStudentId);
      setError('');
      setLastPayment(null);
      setIdempotencyKey(generateId('pay'));
      onClearPreselected();
    }
  }, [preselectedStudentId, onClearPreselected]);

  const matchingStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return studentSummaries.slice(0, 18);
    return studentSummaries
      .filter(
        (item) =>
          item.student.studentName.toLowerCase().includes(q) ||
          item.student.admissionNumber.toLowerCase().includes(q) ||
          item.student.fatherName.toLowerCase().includes(q) ||
          item.student.mobileNumber.toLowerCase().includes(q) ||
          item.className.toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [studentSummaries, searchQuery]);

  const selectedSummary = useMemo(
    () => studentSummaries.find((s) => s.student.id === selectedStudentId) || null,
    [studentSummaries, selectedStudentId]
  );

  const selectedStudentPayments = useMemo(
    () =>
      selectedSummary ? payments.filter((p) => p.studentId === selectedSummary.student.id) : [],
    [selectedSummary, payments]
  );

  function selectStudent(id: string) {
    setSelectedStudentId(id);
    setAmountInput('');
    setRemarks('');
    setError('');
    setLastPayment(null);
    setIdempotencyKey(generateId('pay'));
  }

  function handleRequestPaymentAuthorization(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSummary) return;

    setError('');
    if (!hasCollectionPassword) {
      setError(
        'Set a Fee Collection Password in Settings first so unauthorized users cannot record payments.'
      );
      return;
    }

    const parsedAmount = Number(amountInput);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError('Enter a valid payment amount greater than zero.');
      return;
    }
    if (parsedAmount > selectedSummary.remainingFee) {
      setError(
        `Amount cannot exceed remaining balance (${formatCurrency(
          selectedSummary.remainingFee,
          currencySymbol
        )}).`
      );
      return;
    }

    setEnteredPassword('');
    setAuthError('');
    setShowAuthPass(false);
    setAuthModalOpen(true);
  }

  async function handleConfirmAuthorizedPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSummary) return;

    const parsedAmount = Number(amountInput);
    setAuthError('');
    setSubmitting(true);
    try {
      const record = await onCollectFeeWithPassword(
        {
          studentId: selectedSummary.student.id,
          amountPaid: parsedAmount,
          paymentDate,
          paymentMode,
          remarks,
          idempotencyKey,
        },
        enteredPassword
      );
      setAuthModalOpen(false);
      setEnteredPassword('');
      setLastPayment(record);
      setAmountInput('');
      setRemarks('');
      setIdempotencyKey(generateId('pay'));
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Unable to authorize and save payment.');
    } finally {
      setSubmitting(false);
    }
  }

  const parsedEntered = Number(amountInput);
  const previewRemaining =
    selectedSummary && Number.isFinite(parsedEntered) && parsedEntered > 0
      ? Math.max(0, Math.round((selectedSummary.remainingFee - parsedEntered) * 100) / 100)
      : selectedSummary?.remainingFee ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Fee Collection</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Search a student, verify balances, and authorize payment with your Fee Collection
            Password.
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
          <Lock className="w-3.5 h-3.5 text-teal-700" />
          <span>
            {hasCollectionPassword
              ? 'Password protection active'
              : 'Collection password required in Settings'}
          </span>
        </div>
      </div>

      {!hasCollectionPassword && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <KeyRound className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-amber-950">
                Fee Collection Password is not set yet
              </p>
              <p className="text-xs text-amber-800 mt-0.5">
                To prevent unauthorized users from adding fee payments, please configure a Fee
                Collection Password in Settings before collecting money.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="px-4 py-2 text-xs font-semibold text-amber-950 bg-white border border-amber-300 rounded-lg hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0"
          >
            Set Password in Settings
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Step 1 & 2: Search & Select Student */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200">
            <label
              htmlFor="fee-student-search"
              className="block text-xs font-semibold text-slate-600 mb-2"
            >
              1. Search & Select Student
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="fee-student-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name, admission no., father..."
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
              />
            </div>
          </div>

          {matchingStudents.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              {studentSummaries.length === 0
                ? 'No students enrolled yet. Add students in the Students section first.'
                : 'No students matched your search.'}
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 max-h-[320px] lg:max-h-[540px] overflow-y-auto">
              {matchingStudents.map((item) => {
                const isSelected = item.student.id === selectedStudentId;
                return (
                  <li key={item.student.id}>
                    <button
                      type="button"
                      onClick={() => selectStudent(item.student.id)}
                      className={`w-full text-left px-4 py-3.5 flex items-center justify-between gap-3 transition-colors ${
                        isSelected ? 'bg-slate-900 text-white' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-bold truncate ${
                            isSelected ? 'text-teal-300' : 'student-name-highlight'
                          }`}
                        >
                          {item.student.studentName}
                        </p>
                        <p
                          className={`text-xs mt-0.5 truncate ${
                            isSelected ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          <span className="font-mono">{item.student.admissionNumber}</span> ·{' '}
                          {item.className}
                          {item.student.section ? ` (${item.student.section})` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p
                          className={`text-xs font-mono tabular-nums font-semibold ${
                            isSelected
                              ? item.remainingFee > 0
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                              : item.remainingFee > 0
                                ? 'text-amber-700'
                                : 'text-emerald-700'
                          }`}
                        >
                          {item.remainingFee > 0
                            ? `${formatCurrency(item.remainingFee, currencySymbol)} due`
                            : 'Paid'}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Steps 3-8: Fee Summary & Password-Protected Payment Form */}
        <section className="lg:col-span-7 space-y-5">
          {!selectedSummary ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <h2 className="text-base font-semibold text-slate-900">Select a student to continue</h2>
              <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
                Choose a student from the list to inspect their total fees, previously paid amount,
                remaining balance, or download their full PDF fee statement.
              </p>
            </div>
          ) : (
            <>
              {lastPayment && lastPayment.studentId === selectedSummary.student.id && (
                <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                    <div className="text-sm">
                      <p className="font-semibold text-emerald-950">
                        Payment saved · {lastPayment.transactionId}
                      </p>
                      <p className="text-emerald-800 text-xs mt-0.5">
                        Recorded {formatCurrency(lastPayment.amountPaid, currencySymbol)} on{' '}
                        {formatDisplayDate(lastPayment.paymentDate)}. Automatic encrypted backup
                        triggered.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onViewReceipt(lastPayment)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-emerald-950 bg-white border border-emerald-300 rounded-lg hover:bg-emerald-100 whitespace-nowrap"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Receipt
                    </button>
                    <button
                      type="button"
                      onClick={() => onDownloadStudentPdf(selectedSummary)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 whitespace-nowrap"
                    >
                      <FileDown className="w-3.5 h-3.5" />
                      Fee PDF
                    </button>
                  </div>
                </div>
              )}

              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                {/* Highlighted Student Banner */}
                <div className="cinematic-banner px-5 sm:px-6 py-4 text-white flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-lg sm:text-xl font-bold school-name-highlight truncate">
                      {selectedSummary.student.studentName}
                    </h2>
                    <p className="text-xs text-slate-300 mt-0.5">
                      Admission No.{' '}
                      <span className="font-mono text-white">
                        {selectedSummary.student.admissionNumber}
                      </span>{' '}
                      · S/D of {selectedSummary.student.fatherName} · {selectedSummary.className}
                      {selectedSummary.student.section
                        ? ` (${selectedSummary.student.section})`
                        : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDownloadStudentPdf(selectedSummary)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-950 bg-teal-400 hover:bg-teal-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    Download Fee PDF
                  </button>
                </div>

                <div className="p-5 sm:p-6 space-y-6">
                  {/* Steps 3, 4, 5: Total / Paid / Remaining Display */}
                  <div className="grid grid-cols-3 gap-3 pb-5 border-b border-slate-200">
                    <div>
                      <p className="text-xs font-medium text-slate-500">Total Fee</p>
                      <p className="text-base sm:text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                        {formatCurrency(selectedSummary.totalFee, currencySymbol)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-slate-500">Paid (Jama)</p>
                      <p className="text-base sm:text-xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
                        {formatCurrency(selectedSummary.paidFee, currencySymbol)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs font-medium text-slate-500">Remaining (Baki)</p>
                      <p className="text-base sm:text-xl font-bold font-mono tabular-nums text-amber-700 mt-1">
                        {formatCurrency(selectedSummary.remainingFee, currencySymbol)}
                      </p>
                    </div>
                  </div>

                  {/* Steps 6, 7, 8: Payment Entry Form */}
                  {selectedSummary.totalFee <= 0 ? (
                    <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-900">
                      No annual fee structure is configured for{' '}
                      <strong>{selectedSummary.className}</strong>. Configure it in the Fee
                      Structure section before collecting fees.
                    </div>
                  ) : selectedSummary.remainingFee <= 0 ? (
                    <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-lg text-sm text-emerald-900">
                      Full annual fee has been collected for this student. Remaining balance is{' '}
                      <strong className="font-mono">{formatCurrency(0, currencySymbol)}</strong>.
                    </div>
                  ) : (
                    <form onSubmit={handleRequestPaymentAuthorization} className="space-y-4">
                      {error && (
                        <div className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
                          {error}
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <div className="flex items-center justify-between mb-1">
                            <label
                              htmlFor="payment-amount"
                              className="text-sm font-medium text-slate-700"
                            >
                              Payment Amount ({currencySymbol}) *
                            </label>
                            <div className="flex items-center gap-2 text-xs">
                              <button
                                type="button"
                                onClick={() =>
                                  setAmountInput(
                                    String(
                                      Math.round((selectedSummary.remainingFee / 2) * 100) / 100
                                    )
                                  )
                                }
                                className="text-slate-600 hover:text-teal-700 font-medium"
                              >
                                Half
                              </button>
                              <span className="text-slate-300">·</span>
                              <button
                                type="button"
                                onClick={() => setAmountInput(String(selectedSummary.remainingFee))}
                                className="text-teal-700 hover:text-teal-900 font-semibold"
                              >
                                Full Due
                              </button>
                            </div>
                          </div>
                          <input
                            id="payment-amount"
                            type="number"
                            min="1"
                            max={selectedSummary.remainingFee}
                            step="0.01"
                            required
                            value={amountInput}
                            onChange={(e) => setAmountInput(e.target.value)}
                            placeholder={`Up to ${selectedSummary.remainingFee}`}
                            className="w-full px-3.5 py-2.5 text-base font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="payment-date"
                            className="block text-sm font-medium text-slate-700 mb-1"
                          >
                            Payment Date *
                          </label>
                          <input
                            id="payment-date"
                            type="date"
                            required
                            value={paymentDate}
                            onChange={(e) => setPaymentDate(e.target.value)}
                            className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="payment-mode"
                            className="block text-sm font-medium text-slate-700 mb-1"
                          >
                            Payment Mode
                          </label>
                          <select
                            id="payment-mode"
                            value={paymentMode}
                            onChange={(e) =>
                              setPaymentMode(e.target.value as PaymentRecord['paymentMode'])
                            }
                            className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
                          >
                            <option value="Cash">Cash</option>
                            <option value="UPI">UPI</option>
                            <option value="Bank Transfer">Bank Transfer</option>
                            <option value="Cheque">Cheque</option>
                            <option value="Card">Card</option>
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="payment-remarks"
                            className="block text-sm font-medium text-slate-700 mb-1"
                          >
                            Remarks (optional)
                          </label>
                          <input
                            id="payment-remarks"
                            type="text"
                            value={remarks}
                            onChange={(e) => setRemarks(e.target.value)}
                            placeholder="e.g., Term 2 installment"
                            className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
                          />
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="text-xs text-slate-600">
                          Balance after this payment:{' '}
                          <strong className="font-mono tabular-nums text-slate-900">
                            {formatCurrency(previewRemaining, currencySymbol)}
                          </strong>
                        </div>
                        <button
                          type="submit"
                          disabled={!hasCollectionPassword}
                          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors disabled:opacity-50"
                        >
                          <Lock className="w-4 h-4" />
                          Authorize & Save Payment
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>

              {/* Student's Previous Payments */}
              {selectedStudentPayments.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Previous Payments for {selectedSummary.student.studentName}
                    </h3>
                    <span className="text-xs font-mono text-slate-500">
                      {selectedStudentPayments.length} record(s)
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <th className="py-2.5 px-4">Date</th>
                          <th className="py-2.5 px-4">Transaction ID</th>
                          <th className="py-2.5 px-4 text-right">Previous Bal.</th>
                          <th className="py-2.5 px-4 text-right">Paid</th>
                          <th className="py-2.5 px-4 text-right">Remaining</th>
                          <th className="py-2.5 px-4 text-right">Receipt</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {selectedStudentPayments.map((p) => (
                          <tr key={p.transactionId}>
                            <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {formatDisplayDate(p.paymentDate)}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                              {p.transactionId}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              {formatCurrency(p.previousBalance, currencySymbol)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                              {formatCurrency(p.amountPaid, currencySymbol)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {formatCurrency(p.remainingBalance, currencySymbol)}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => onViewReceipt(p)}
                                className="text-teal-700 hover:underline font-medium"
                              >
                                Receipt
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {/* Fee Collection Password Authorization Modal */}
      <Modal
        open={authModalOpen}
        title="Verify Fee Collection Password"
        subtitle="Enter the security password configured in Settings to record this payment."
        onClose={() => {
          if (!submitting) setAuthModalOpen(false);
        }}
      >
        {selectedSummary && (
          <form onSubmit={handleConfirmAuthorizedPayment} className="space-y-4">
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Student</span>
                <span className="font-bold text-slate-900">
                  {selectedSummary.student.studentName}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Payment Amount</span>
                <span className="font-mono font-bold text-emerald-700 tabular-nums">
                  {formatCurrency(Number(amountInput) || 0, currencySymbol)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Date & Mode</span>
                <span className="font-mono text-xs text-slate-700">
                  {formatDisplayDate(paymentDate)} · {paymentMode}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200">
                <span className="text-slate-500">Remaining After Payment</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatCurrency(previewRemaining, currencySymbol)}
                </span>
              </div>
            </div>

            {authError && (
              <div className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
                {authError}
              </div>
            )}

            <div>
              <label
                htmlFor="fee-auth-password"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Fee Collection Password *
              </label>
              <div className="relative">
                <input
                  id="fee-auth-password"
                  type={showAuthPass ? 'text' : 'password'}
                  required
                  autoFocus
                  value={enteredPassword}
                  onChange={(e) => setEnteredPassword(e.target.value)}
                  placeholder="Enter your Settings fee collection password"
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
                />
                <button
                  type="button"
                  onClick={() => setShowAuthPass((v) => !v)}
                  aria-label={showAuthPass ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                >
                  {showAuthPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setAuthModalOpen(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !enteredPassword.trim()}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
              >
                <Lock className="w-4 h-4" />
                {submitting ? 'Verifying & Saving...' : 'Confirm & Save Payment'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
