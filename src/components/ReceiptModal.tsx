import React from 'react';
import { Printer } from 'lucide-react';
import type { PaymentRecord } from '../types/school';
import { formatCurrency, formatDisplayDate, formatDisplayDateTime } from '../lib/compat';
import { Modal } from './Modal';

interface ReceiptModalProps {
  payment: PaymentRecord | null;
  schoolName: string;
  academicYear: string;
  currencySymbol: string;
  onClose: () => void;
}

export function ReceiptModal({
  payment,
  schoolName,
  academicYear,
  currencySymbol,
  onClose,
}: ReceiptModalProps) {
  if (!payment) return null;

  return (
    <Modal
      open={Boolean(payment)}
      title="Fee Payment Receipt"
      subtitle={`Transaction ${payment.transactionId}`}
      onClose={onClose}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-6">
        <div className="border border-slate-200 rounded-lg p-6 bg-white">
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <h3 className="text-base font-bold text-slate-900">{schoolName}</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Official Fee Receipt · Academic Year {academicYear}
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-500">Transaction ID</p>
              <p className="text-sm font-mono font-semibold text-slate-900 tabular-nums">
                {payment.transactionId}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 py-4 border-b border-slate-100 text-sm">
            <div>
              <p className="text-xs text-slate-500">Student Name</p>
              <p className="font-medium text-slate-900 mt-0.5">{payment.studentName}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Admission Number</p>
              <p className="font-mono text-slate-900 mt-0.5 tabular-nums">
                {payment.admissionNumber || '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Class & Section</p>
              <p className="text-slate-900 mt-0.5">
                {payment.className}
                {payment.section ? ` · Section ${payment.section}` : ''}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Payment Date</p>
              <p className="font-mono text-slate-900 mt-0.5 tabular-nums">
                {formatDisplayDate(payment.paymentDate)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Student ID</p>
              <p className="font-mono text-xs text-slate-700 mt-0.5 tabular-nums">
                {payment.studentId}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Payment Mode</p>
              <p className="text-slate-900 mt-0.5">{payment.paymentMode}</p>
            </div>
          </div>

          <div className="pt-4 space-y-2 text-sm">
            <div className="flex items-center justify-between text-slate-600">
              <span>Previous Balance</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(payment.previousBalance, currencySymbol)}
              </span>
            </div>
            <div className="flex items-center justify-between text-base font-semibold text-slate-900 py-2 border-y border-slate-200">
              <span>Amount Paid</span>
              <span className="font-mono tabular-nums text-emerald-700">
                {formatCurrency(payment.amountPaid, currencySymbol)}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-700 font-medium">
              <span>Remaining Balance</span>
              <span className="font-mono tabular-nums">
                {formatCurrency(payment.remainingBalance, currencySymbol)}
              </span>
            </div>
          </div>

          {payment.remarks && (
            <div className="mt-4 pt-3 border-t border-slate-100 text-xs text-slate-600">
              <span className="font-medium text-slate-700">Remarks: </span>
              {payment.remarks}
            </div>
          )}

          <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-400">
            <span>Recorded: {formatDisplayDateTime(payment.createdAt)}</span>
            <span>Permanent Ledger Entry</span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 no-print">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors"
          >
            <Printer className="w-4 h-4" />
            Print Receipt
          </button>
        </div>
      </div>
    </Modal>
  );
}
