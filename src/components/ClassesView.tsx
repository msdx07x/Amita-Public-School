import React, { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import type { ClassFeeSummary, SchoolClass } from '../types/school';
import { formatCurrency } from '../lib/compat';
import { Modal } from './Modal';

interface ClassesViewProps {
  classSummaries: ClassFeeSummary[];
  currencySymbol: string;
  onAddClass: (input: { name: string; sections: string[] }) => Promise<void>;
  onEditClass: (id: string, input: { name: string; sections: string[] }) => Promise<void>;
  onDeleteClass: (id: string) => Promise<void>;
}

export function ClassesView({
  classSummaries,
  currencySymbol,
  onAddClass,
  onEditClass,
  onDeleteClass,
}: ClassesViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<SchoolClass | null>(null);
  const [name, setName] = useState('');
  const [sectionsText, setSectionsText] = useState('A, B');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<ClassFeeSummary | null>(null);
  const [deleteError, setDeleteError] = useState('');

  function openAddModal() {
    setEditingClass(null);
    setName('');
    setSectionsText('A, B');
    setFormError('');
    setModalOpen(true);
  }

  function openEditModal(cls: SchoolClass) {
    setEditingClass(cls);
    setName(cls.name);
    setSectionsText(cls.sections.join(', '));
    setFormError('');
    setModalOpen(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    const sections = sectionsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    setSubmitting(true);
    try {
      if (editingClass) {
        await onEditClass(editingClass.id, { name, sections });
      } else {
        await onAddClass({ name, sections });
      }
      setModalOpen(false);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Unable to save class.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleteError('');
    setSubmitting(true);
    try {
      await onDeleteClass(deleteTarget.schoolClass.id);
      setDeleteTarget(null);
    } catch (err: unknown) {
      setDeleteError(err instanceof Error ? err.message : 'Unable to delete class.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Class Management</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Create classes, manage optional sections, and monitor class enrollment counts.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Class
        </button>
      </div>

      {classSummaries.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <h2 className="text-base font-semibold text-slate-900">No classes created yet</h2>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            Add your school classes (such as Class 1, Class 2, or Grade 10) before enrolling
            students and assigning annual fee structures.
          </p>
          <button
            type="button"
            onClick={openAddModal}
            className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 transition-colors"
          >
            <Plus className="w-4 h-4" />
            Add First Class
          </button>
        </div>
      ) : (
        <>
          <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                    <th className="py-3 px-5">Class Name</th>
                    <th className="py-3 px-4">Sections</th>
                    <th className="py-3 px-4 text-right">Total Students</th>
                    <th className="py-3 px-4 text-right">Annual Fee / Student</th>
                    <th className="py-3 px-4 text-right">Total Collected</th>
                    <th className="py-3 px-5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {classSummaries.map((row) => (
                    <tr key={row.schoolClass.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-5 font-semibold text-slate-900">
                        {row.schoolClass.name}
                      </td>
                      <td className="py-3.5 px-4 text-slate-600">
                        {row.schoolClass.sections.length > 0
                          ? row.schoolClass.sections.join(', ')
                          : 'No sections'}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                        {row.studentCount}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {row.annualFeePerStudent > 0
                          ? formatCurrency(row.annualFeePerStudent, currencySymbol)
                          : 'Not set'}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                        {formatCurrency(row.totalCollected, currencySymbol)}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditModal(row.schoolClass)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError('');
                              setDeleteTarget(row);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="md:hidden grid grid-cols-1 sm:grid-cols-2 gap-3">
            {classSummaries.map((row) => (
              <div
                key={row.schoolClass.id}
                className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900">{row.schoolClass.name}</h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Sections:{' '}
                      {row.schoolClass.sections.length > 0
                        ? row.schoolClass.sections.join(', ')
                        : 'None'}
                    </p>
                  </div>
                  <span className="text-xs font-mono font-semibold text-slate-700">
                    {row.studentCount} stu.
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2.5 border-t border-slate-100 text-xs">
                  <div>
                    <p className="text-slate-400">Annual Fee</p>
                    <p className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                      {row.annualFeePerStudent > 0
                        ? formatCurrency(row.annualFeePerStudent, currencySymbol)
                        : 'Not set'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-slate-400">Collected</p>
                    <p className="font-mono tabular-nums font-semibold text-emerald-700 mt-0.5">
                      {formatCurrency(row.totalCollected, currencySymbol)}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => openEditModal(row.schoolClass)}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError('');
                      setDeleteTarget(row);
                    }}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 text-xs font-medium text-red-700 bg-white border border-red-200 rounded-lg"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Add / Edit Class Modal */}
      <Modal
        open={modalOpen}
        title={editingClass ? 'Edit Class' : 'Add New Class'}
        subtitle="Changes are saved and immediately backed up to Telegram in the background."
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
              {formError}
            </div>
          )}

          <div>
            <label htmlFor="class-name" className="block text-sm font-medium text-slate-700 mb-1">
              Class Name
            </label>
            <input
              id="class-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Class 1, Nursery, Grade 10"
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
            />
          </div>

          <div>
            <label
              htmlFor="class-sections"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Sections (optional, comma-separated)
            </label>
            <input
              id="class-sections"
              type="text"
              value={sectionsText}
              onChange={(e) => setSectionsText(e.target.value)}
              placeholder="e.g., A, B, C (leave blank if not required)"
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
            >
              {submitting ? 'Saving...' : editingClass ? 'Save Changes' : 'Add Class'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Safe Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        title="Delete Class Safely"
        subtitle={deleteTarget?.schoolClass.name}
        onClose={() => setDeleteTarget(null)}
      >
        {deleteTarget && (
          <div className="space-y-4">
            {deleteError && (
              <div className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
                {deleteError}
              </div>
            )}

            {deleteTarget.studentCount > 0 ? (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-900">
                <p className="font-semibold">Deletion blocked to protect student records</p>
                <p className="mt-1">
                  <strong>{deleteTarget.schoolClass.name}</strong> currently has{' '}
                  <strong>{deleteTarget.studentCount}</strong> enrolled student(s). Transfer all
                  students to another class in the Students section before deleting this class.
                </p>
              </div>
            ) : (
              <p className="text-sm text-slate-700">
                Are you sure you want to delete <strong>{deleteTarget.schoolClass.name}</strong>?
                Its class fee structure will also be removed. Historical payment records are never
                deleted.
              </p>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Close
              </button>
              {deleteTarget.studentCount === 0 && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleConfirmDelete}
                  className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50"
                >
                  {submitting ? 'Deleting...' : 'Confirm Delete'}
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
