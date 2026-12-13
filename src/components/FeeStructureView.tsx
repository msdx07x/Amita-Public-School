import React, { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { ClassFeeSummary, FeeBreakdownItem, FeeStructure } from '../types/school';
import { formatCurrency, formatDisplayDateTime } from '../lib/compat';
import { Modal } from './Modal';

interface FeeStructureViewProps {
  classSummaries: ClassFeeSummary[];
  feeStructures: FeeStructure[];
  currencySymbol: string;
  academicYear: string;
  onSaveFeeStructure: (input: {
    classId: string;
    totalAnnualFee: number;
    breakdown: FeeBreakdownItem[];
    academicYear: string;
  }) => Promise<void>;
}

export function FeeStructureView({
  classSummaries,
  feeStructures,
  currencySymbol,
  academicYear,
  onSaveFeeStructure,
}: FeeStructureViewProps) {
  const feeMap = new Map(feeStructures.map((f) => [f.classId, f]));

  const [editingClass, setEditingClass] = useState<ClassFeeSummary | null>(null);
  const [totalAnnualFee, setTotalAnnualFee] = useState('');
  const [breakdown, setBreakdown] = useState<FeeBreakdownItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  function openEditor(summary: ClassFeeSummary) {
    const existing = feeMap.get(summary.schoolClass.id);
    setEditingClass(summary);
    setTotalAnnualFee(existing ? String(existing.totalAnnualFee) : '');
    setBreakdown(
      existing && existing.breakdown.length > 0
        ? existing.breakdown.map((b) => ({ ...b }))
        : []
    );
    setError('');
  }

  function addBreakdownRow() {
    setBreakdown((prev) => [...prev, { label: '', amount: 0 }]);
  }

  function updateBreakdownRow(index: number, patch: Partial<FeeBreakdownItem>) {
    setBreakdown((prev) => {
      const next = prev.map((item, i) => (i === index ? { ...item, ...patch } : item));
      const sum = next.reduce((acc, item) => acc + (Number(item.amount) || 0), 0);
      if (sum > 0) {
        setTotalAnnualFee(String(sum));
      }
      return next;
    });
  }

  function removeBreakdownRow(index: number) {
    setBreakdown((prev) => {
      const next = prev.filter((_, i) => i !== index);
      const sum = next.reduce((acc, item) => acc + (Number(item.amount) || 0), 0);
      if (next.length > 0) {
        setTotalAnnualFee(String(sum));
      }
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingClass) return;
    setError('');
    const parsedTotal = Number(totalAnnualFee);
    if (!Number.isFinite(parsedTotal) || parsedTotal <= 0) {
      setError('Enter a valid annual fee greater than zero.');
      return;
    }

    setSubmitting(true);
    try {
      await onSaveFeeStructure({
        classId: editingClass.schoolClass.id,
        totalAnnualFee: parsedTotal,
        breakdown,
        academicYear,
      });
      setEditingClass(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to save fee structure.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Class-wise Fee Structure</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Configure total annual fees per class. Paid and remaining balances recalculate
          automatically without ever modifying previous payment records.
        </p>
      </div>

      {classSummaries.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <h2 className="text-base font-semibold text-slate-900">No classes available</h2>
          <p className="text-sm text-slate-500 mt-1">
            Add classes in the Classes tab first to configure their annual fee structures.
          </p>
        </div>
      ) : (
        <>
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                    <th className="py-3 px-5">Class</th>
                    <th className="py-3 px-4 text-right">Annual Fee / Student</th>
                    <th className="py-3 px-4">Fee Components</th>
                    <th className="py-3 px-4 text-right">Students</th>
                    <th className="py-3 px-4 text-right">Class Collected</th>
                    <th className="py-3 px-4 text-right">Class Remaining</th>
                    <th className="py-3 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {classSummaries.map((row) => {
                    const structure = feeMap.get(row.schoolClass.id);
                    return (
                      <tr
                        key={row.schoolClass.id}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="py-3.5 px-5">
                          <p className="font-semibold text-slate-900">{row.schoolClass.name}</p>
                          {structure?.updatedAt && (
                            <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
                              Updated {formatDisplayDateTime(structure.updatedAt)}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {structure
                            ? formatCurrency(structure.totalAnnualFee, currencySymbol)
                            : 'Not configured'}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-600">
                          {structure && structure.breakdown.length > 0 ? (
                            <span>
                              {structure.breakdown
                                .map(
                                  (b) => `${b.label}: ${formatCurrency(b.amount, currencySymbol)}`
                                )
                                .join(' · ')}
                            </span>
                          ) : (
                            <span className="text-slate-400">Single annual lump sum</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {row.studentCount}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-emerald-700 font-medium">
                          {formatCurrency(row.totalCollected, currencySymbol)}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums text-amber-700">
                          {formatCurrency(row.totalRemaining, currencySymbol)}
                        </td>
                        <td className="py-3.5 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => openEditor(row)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            {structure ? 'Edit Fee' : 'Set Fee'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="md:hidden space-y-3">
            {classSummaries.map((row) => {
              const structure = feeMap.get(row.schoolClass.id);
              return (
                <div
                  key={row.schoolClass.id}
                  className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">{row.schoolClass.name}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {row.studentCount} student(s) enrolled
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditor(row)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-white bg-slate-900 rounded-lg whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5 text-teal-300" />
                      {structure ? 'Edit Fee' : 'Set Fee'}
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-slate-100 text-xs">
                    <div>
                      <p className="text-slate-400">Annual Fee</p>
                      <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                        {structure
                          ? formatCurrency(structure.totalAnnualFee, currencySymbol)
                          : 'Not set'}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-400">Collected</p>
                      <p className="font-mono tabular-nums font-semibold text-emerald-700 mt-0.5">
                        {formatCurrency(row.totalCollected, currencySymbol)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-slate-400">Remaining</p>
                      <p className="font-mono tabular-nums font-semibold text-amber-700 mt-0.5">
                        {formatCurrency(row.totalRemaining, currencySymbol)}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Fee Structure Modal */}
      <Modal
        open={Boolean(editingClass)}
        title={editingClass ? `Fee Structure — ${editingClass.schoolClass.name}` : 'Fee Structure'}
        subtitle="Updating a fee structure preserves all historical payment transactions unchanged."
        onClose={() => setEditingClass(null)}
        maxWidthClass="max-w-xl"
      >
        {editingClass && (
          <form onSubmit={handleSubmit} className="space-y-5">
            {error && (
              <div className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
                {error}
              </div>
            )}

            <div>
              <label
                htmlFor="annual-fee-input"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Total Annual Fee ({currencySymbol}) *
              </label>
              <input
                id="annual-fee-input"
                type="number"
                min="1"
                step="0.01"
                required
                value={totalAnnualFee}
                onChange={(e) => setTotalAnnualFee(e.target.value)}
                placeholder="e.g., 24000"
                className="w-full px-3.5 py-2.5 text-base font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
              />
            </div>

            <div className="pt-3 border-t border-slate-100">
              <div className="flex items-center justify-between mb-2">
                <p className="text-sm font-medium text-slate-700">
                  Optional Itemized Breakdown
                </p>
                <button
                  type="button"
                  onClick={addBreakdownRow}
                  className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Component
                </button>
              </div>

              {breakdown.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Leave empty to track a single annual fee figure, or add itemized heads (Tuition,
                  Exam, Lab) to auto-sum the total.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {breakdown.map((item, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={item.label}
                        onChange={(e) => updateBreakdownRow(idx, { label: e.target.value })}
                        placeholder="Fee head (e.g., Tuition)"
                        className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                      />
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.amount || ''}
                        onChange={(e) =>
                          updateBreakdownRow(idx, { amount: Number(e.target.value) || 0 })
                        }
                        placeholder="Amount"
                        className="w-32 px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => removeBreakdownRow(idx)}
                        aria-label="Remove fee component"
                        className="p-2 text-slate-400 hover:text-red-600 rounded-lg"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setEditingClass(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
              >
                {submitting ? 'Saving...' : 'Save Fee Structure'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
