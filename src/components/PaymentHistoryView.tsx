import React, { useMemo, useState } from 'react';
import { Download, Printer, Search } from 'lucide-react';
import type { PaymentRecord } from '../types/school';
import { formatCurrency, formatDisplayDate, formatLocalDate, triggerFileDownload } from '../lib/compat';

interface PaymentHistoryViewProps {
  payments: PaymentRecord[];
  currencySymbol: string;
  onViewReceipt: (payment: PaymentRecord) => void;
}

export function PaymentHistoryView({
  payments,
  currencySymbol,
  onViewReceipt,
}: PaymentHistoryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const filteredPayments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return payments.filter((p) => {
      if (fromDate && p.paymentDate < fromDate) return false;
      if (toDate && p.paymentDate > toDate) return false;
      if (!q) return true;
      return (
        p.studentName.toLowerCase().includes(q) ||
        p.studentId.toLowerCase().includes(q) ||
        p.transactionId.toLowerCase().includes(q) ||
        p.admissionNumber.toLowerCase().includes(q) ||
        p.className.toLowerCase().includes(q)
      );
    });
  }, [payments, searchQuery, fromDate, toDate]);

  const filteredTotal = useMemo(
    () => Math.round(filteredPayments.reduce((sum, p) => sum + p.amountPaid, 0) * 100) / 100,
    [filteredPayments]
  );

  function handleExportCsv() {
    const headers = [
      'Transaction ID',
      'Payment Date',
      'Student ID',
      'Student Name',
      'Admission Number',
      'Class',
      'Section',
      'Amount Paid',
      'Previous Balance',
      'Remaining Balance',
      'Payment Mode',
      'Remarks',
    ];

    const escapeCsv = (val: string | number | undefined) => {
      const str = String(val ?? '');
      if (/[",\n]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const rows = filteredPayments.map((p) =>
      [
        p.transactionId,
        p.paymentDate,
        p.studentId,
        p.studentName,
        p.admissionNumber,
        p.className,
        p.section,
        p.amountPaid,
        p.previousBalance,
        p.remainingBalance,
        p.paymentMode,
        p.remarks || '',
      ]
        .map(escapeCsv)
        .join(',')
    );

    const csv = [headers.join(','), ...rows].join('\n');
    const bytes = new TextEncoder().encode(csv);
    triggerFileDownload(bytes, `PaymentHistory_${formatLocalDate()}.csv`, 'text/csv;charset=utf-8');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Payment History</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Permanent, append-only ledger of all fee transactions. Existing payment records are
            never overwritten.
          </p>
        </div>
        <button
          type="button"
          disabled={filteredPayments.length === 0}
          onClick={handleExportCsv}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          Export CSV
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by transaction ID, student name, student ID, or class..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 text-sm">
          <div className="flex items-center gap-2">
            <label htmlFor="hist-from" className="text-xs text-slate-500">
              From
            </label>
            <input
              id="hist-from"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="hist-to" className="text-xs text-slate-500">
              To
            </label>
            <input
              id="hist-to"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded-lg"
            />
          </div>
          {(fromDate || toDate || searchQuery) && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setFromDate('');
                setToDate('');
              }}
              className="text-xs font-medium text-teal-700 hover:underline"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-slate-600">
        <span>
          Showing <strong className="font-mono text-slate-900">{filteredPayments.length}</strong>{' '}
          transaction(s)
        </span>
        <span>
          Filtered Total:{' '}
          <strong className="font-mono tabular-nums text-emerald-700">
            {formatCurrency(filteredTotal, currencySymbol)}
          </strong>
        </span>
      </div>

      {filteredPayments.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="text-base font-semibold text-slate-900">
            {payments.length === 0 ? 'No payments recorded yet' : 'No matching transactions'}
          </p>
          <p className="text-sm text-slate-500 mt-1">
            {payments.length === 0
              ? 'Collected fees will appear permanently in this ledger.'
              : 'Clear or adjust your date range and search filters.'}
          </p>
        </div>
      ) : (
        <>
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                    <th className="py-3 px-4">Transaction ID</th>
                    <th className="py-3 px-4">Payment Date</th>
                    <th className="py-3 px-4">Student ID</th>
                    <th className="py-3 px-4">Student Name</th>
                    <th className="py-3 px-4 text-right">Prev. Balance</th>
                    <th className="py-3 px-4 text-right">Amount Paid</th>
                    <th className="py-3 px-4 text-right">Rem. Balance</th>
                    <th className="py-3 px-4 text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPayments.map((p) => (
                    <tr key={p.transactionId} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3 px-4 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                        {p.transactionId}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        {formatDisplayDate(p.paymentDate)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                        {p.studentId}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-bold student-name-highlight">{p.studentName}</p>
                        <p className="text-xs text-slate-500">
                          {p.className}
                          {p.section ? ` (${p.section})` : ''} · {p.paymentMode}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {formatCurrency(p.previousBalance, currencySymbol)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700">
                        {formatCurrency(p.amountPaid, currencySymbol)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                        {formatCurrency(p.remainingBalance, currencySymbol)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onViewReceipt(p)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900 whitespace-nowrap"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          Receipt
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="md:hidden space-y-3">
            {filteredPayments.map((p) => (
              <div
                key={p.transactionId}
                className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-base font-bold student-name-highlight truncate">
                      {p.studentName}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {p.className}
                      {p.section ? ` (${p.section})` : ''} · {p.paymentMode} ·{' '}
                      {formatDisplayDate(p.paymentDate)}
                    </p>
                  </div>
                  <p className="text-base font-mono tabular-nums font-bold text-emerald-700 shrink-0">
                    +{formatCurrency(p.amountPaid, currencySymbol)}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 pt-2.5 border-t border-slate-100 text-xs">
                  <div>
                    <p className="text-slate-400">Prev → Rem Balance</p>
                    <p className="font-mono tabular-nums text-slate-700 mt-0.5">
                      {formatCurrency(p.previousBalance, currencySymbol)} →{' '}
                      <strong>{formatCurrency(p.remainingBalance, currencySymbol)}</strong>
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-slate-500">{p.transactionId}</p>
                    <button
                      type="button"
                      onClick={() => onViewReceipt(p)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 mt-1"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      View Receipt
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
