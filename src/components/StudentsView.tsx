import React, { useMemo, useState } from 'react';
import { ArrowRightLeft, Eye, FileDown, Pencil, Plus, Search, Wallet } from 'lucide-react';
import type { PaymentRecord, SchoolClass, Student, StudentFeeSummary } from '../types/school';
import type { StudentInput } from '../lib/db';
import { formatCurrency, formatDisplayDate, formatLocalDate } from '../lib/compat';
import { Modal } from './Modal';

interface StudentsViewProps {
  classes: SchoolClass[];
  studentSummaries: StudentFeeSummary[];
  payments: PaymentRecord[];
  currencySymbol: string;
  onAddStudent: (input: StudentInput) => Promise<void>;
  onEditStudent: (id: string, input: StudentInput) => Promise<void>;
  onTransferStudent: (
    studentId: string,
    targetClassId: string,
    targetSection: string
  ) => Promise<void>;
  onCollectFeeForStudent: (studentId: string) => void;
  onDownloadStudentPdf: (summary: StudentFeeSummary) => void;
  onViewReceipt: (payment: PaymentRecord) => void;
}

const EMPTY_FORM: StudentInput = {
  studentName: '',
  fatherName: '',
  admissionNumber: '',
  mobileNumber: '',
  classId: '',
  section: '',
  admissionDate: formatLocalDate(),
  address: '',
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function StudentsView({
  classes,
  studentSummaries,
  payments,
  currencySymbol,
  onAddStudent,
  onEditStudent,
  onTransferStudent,
  onCollectFeeForStudent,
  onDownloadStudentPdf,
  onViewReceipt,
}: StudentsViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [classFilter, setClassFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Paid' | 'Partial' | 'Unpaid'>('all');

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [form, setForm] = useState<StudentInput>(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [profileStudentId, setProfileStudentId] = useState<string | null>(null);

  const [transferTarget, setTransferTarget] = useState<StudentFeeSummary | null>(null);
  const [transferClassId, setTransferClassId] = useState('');
  const [transferSection, setTransferSection] = useState('');
  const [transferError, setTransferError] = useState('');

  const filteredSummaries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return studentSummaries.filter((item) => {
      if (classFilter !== 'all' && item.student.classId !== classFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.student.studentName.toLowerCase().includes(q) ||
        item.student.admissionNumber.toLowerCase().includes(q) ||
        item.student.fatherName.toLowerCase().includes(q) ||
        item.student.mobileNumber.toLowerCase().includes(q) ||
        item.className.toLowerCase().includes(q)
      );
    });
  }, [studentSummaries, searchQuery, classFilter, statusFilter]);

  const activeProfile = useMemo(
    () => studentSummaries.find((s) => s.student.id === profileStudentId) || null,
    [studentSummaries, profileStudentId]
  );

  const activeProfilePayments = useMemo(
    () =>
      activeProfile ? payments.filter((p) => p.studentId === activeProfile.student.id) : [],
    [activeProfile, payments]
  );

  const selectedFormClass = classes.find((c) => c.id === form.classId);
  const selectedTransferClass = classes.find((c) => c.id === transferClassId);

  function openAddModal() {
    const defaultClass = classes[0];
    setEditingStudent(null);
    setForm({
      ...EMPTY_FORM,
      classId: defaultClass?.id || '',
      section: defaultClass?.sections[0] || '',
      admissionDate: formatLocalDate(),
    });
    setFormError('');
    setFormModalOpen(true);
  }

  function openEditModal(student: Student) {
    setEditingStudent(student);
    setForm({
      studentName: student.studentName,
      fatherName: student.fatherName,
      admissionNumber: student.admissionNumber,
      mobileNumber: student.mobileNumber,
      classId: student.classId,
      section: student.section,
      admissionDate: student.admissionDate,
      address: student.address || '',
    });
    setFormError('');
    setFormModalOpen(true);
  }

  function openTransferModal(summary: StudentFeeSummary) {
    setTransferTarget(summary);
    const otherClass = classes.find((c) => c.id !== summary.student.classId) || classes[0];
    setTransferClassId(otherClass?.id || summary.student.classId);
    setTransferSection(otherClass?.sections[0] || '');
    setTransferError('');
  }

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    setSubmitting(true);
    try {
      if (editingStudent) {
        await onEditStudent(editingStudent.id, form);
      } else {
        await onAddStudent(form);
      }
      setFormModalOpen(false);
    } catch (err: unknown) {
      setFormError(err instanceof Error ? err.message : 'Unable to save student record.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTransferSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!transferTarget) return;
    setTransferError('');
    setSubmitting(true);
    try {
      await onTransferStudent(transferTarget.student.id, transferClassId, transferSection);
      setTransferTarget(null);
    } catch (err: unknown) {
      setTransferError(err instanceof Error ? err.message : 'Unable to transfer student.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Student Directory</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Register students, view profiles, transfer classes, and download complete PDF fee
            statements.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          disabled={classes.length === 0}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4 text-teal-300" />
          Add Student
        </button>
      </div>

      {classes.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <h2 className="text-base font-semibold text-slate-900">Add a class first</h2>
          <p className="text-sm text-slate-500 mt-1">
            Students must be assigned to an existing class. Create at least one class in the Classes
            section first.
          </p>
        </div>
      ) : (
        <>
          {/* Search & Filter Toolbar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name, admission no., father's name, or mobile..."
                className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <select
                aria-label="Filter by class"
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-600/30"
              >
                <option value="all">All Classes</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg overflow-x-auto">
                {(['all', 'Paid', 'Partial', 'Unpaid'] as const).map((status) => (
                  <button
                    key={status}
                    type="button"
                    onClick={() => setStatusFilter(status)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      statusFilter === status
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {status === 'all' ? 'All' : status}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredSummaries.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
              <p className="text-base font-semibold text-slate-900">
                {studentSummaries.length === 0 ? 'No students enrolled yet' : 'No matching students'}
              </p>
              <p className="text-sm text-slate-500 mt-1">
                {studentSummaries.length === 0
                  ? 'Add your first student to start tracking fee balances and PDF fee statements.'
                  : 'Try adjusting your search query or class filter.'}
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Data Table */}
              <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-medium text-slate-600">
                        <th className="py-3 px-5">Student & Father&apos;s Name</th>
                        <th className="py-3 px-4">Admission No.</th>
                        <th className="py-3 px-4">Class</th>
                        <th className="py-3 px-4">Mobile</th>
                        <th className="py-3 px-4 text-right">Paid / Total</th>
                        <th className="py-3 px-4 text-right">Remaining</th>
                        <th className="py-3 px-5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredSummaries.map((item) => (
                        <tr
                          key={item.student.id}
                          className="hover:bg-slate-50/80 transition-colors"
                        >
                          <td className="py-3.5 px-5">
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-lg bg-slate-900 text-teal-300 font-mono text-xs font-semibold flex items-center justify-center shrink-0">
                                {getInitials(item.student.studentName)}
                              </div>
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => setProfileStudentId(item.student.id)}
                                  className="font-bold student-name-highlight hover:text-teal-700 text-left block truncate"
                                >
                                  {item.student.studentName}
                                </button>
                                <p className="text-xs text-slate-500 mt-0.5 truncate">
                                  S/D of {item.student.fatherName}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums text-slate-700">
                            {item.student.admissionNumber}
                          </td>
                          <td className="py-3.5 px-4 text-slate-700 whitespace-nowrap">
                            {item.className}
                            {item.student.section ? ` · ${item.student.section}` : ''}
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums text-slate-600">
                            {item.student.mobileNumber}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            <span className="text-emerald-700 font-semibold">
                              {formatCurrency(item.paidFee, currencySymbol)}
                            </span>
                            <span className="text-slate-400"> / </span>
                            <span className="text-slate-700">
                              {formatCurrency(item.totalFee, currencySymbol)}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                            <span
                              className={
                                item.remainingFee > 0 ? 'text-amber-700' : 'text-emerald-700'
                              }
                            >
                              {formatCurrency(item.remainingFee, currencySymbol)}
                            </span>
                          </td>
                          <td className="py-3.5 px-5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                title="Download complete fee statement PDF"
                                onClick={() => onDownloadStudentPdf(item)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors"
                              >
                                <FileDown className="w-3.5 h-3.5 text-teal-700" />
                                PDF
                              </button>
                              <button
                                type="button"
                                title="View student profile"
                                onClick={() => setProfileStudentId(item.student.id)}
                                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                title="Edit student"
                                onClick={() => openEditModal(item.student)}
                                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                title="Transfer class"
                                onClick={() => openTransferModal(item)}
                                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
                              >
                                <ArrowRightLeft className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onCollectFeeForStudent(item.student.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md transition-colors whitespace-nowrap"
                              >
                                <Wallet className="w-3.5 h-3.5" />
                                Collect
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Card View */}
              <div className="md:hidden space-y-3">
                {filteredSummaries.map((item) => (
                  <div
                    key={item.student.id}
                    className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-lg bg-slate-900 text-teal-300 font-mono text-xs font-bold flex items-center justify-center shrink-0">
                          {getInitials(item.student.studentName)}
                        </div>
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => setProfileStudentId(item.student.id)}
                            className="text-base font-bold student-name-highlight text-left block truncate"
                          >
                            {item.student.studentName}
                          </button>
                          <p className="text-xs text-slate-500 truncate">
                            S/D of {item.student.fatherName} · {item.className}
                            {item.student.section ? ` (${item.student.section})` : ''}
                          </p>
                        </div>
                      </div>
                      <span className="text-xs font-mono text-slate-500 shrink-0">
                        {item.student.admissionNumber}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 text-xs">
                      <div>
                        <p className="text-slate-400">Total Fee</p>
                        <p className="font-mono tabular-nums font-semibold text-slate-900 mt-0.5">
                          {formatCurrency(item.totalFee, currencySymbol)}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-400">Paid (Jama)</p>
                        <p className="font-mono tabular-nums font-semibold text-emerald-700 mt-0.5">
                          {formatCurrency(item.paidFee, currencySymbol)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-slate-400">Remaining</p>
                        <p
                          className={`font-mono tabular-nums font-semibold mt-0.5 ${
                            item.remainingFee > 0 ? 'text-amber-700' : 'text-emerald-700'
                          }`}
                        >
                          {formatCurrency(item.remainingFee, currencySymbol)}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => onDownloadStudentPdf(item)}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1 px-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg"
                      >
                        <FileDown className="w-3.5 h-3.5 text-teal-700" />
                        PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => setProfileStudentId(item.student.id)}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1 px-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(item.student)}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1 px-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => onCollectFeeForStudent(item.student.id)}
                        className="min-h-[40px] inline-flex items-center justify-center gap-1 px-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
                      >
                        <Wallet className="w-3.5 h-3.5" />
                        Pay
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {/* Add / Edit Student Modal */}
      <Modal
        open={formModalOpen}
        title={editingStudent ? 'Edit Student Details' : 'Register New Student'}
        subtitle="Admission numbers are strictly unique across all classes."
        onClose={() => setFormModalOpen(false)}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleFormSubmit} className="space-y-4">
          {formError && (
            <div className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Student Name *
              </label>
              <input
                type="text"
                required
                value={form.studentName}
                onChange={(e) => setForm({ ...form, studentName: e.target.value })}
                placeholder="Full student name"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Father&apos;s Name *
              </label>
              <input
                type="text"
                required
                value={form.fatherName}
                onChange={(e) => setForm({ ...form, fatherName: e.target.value })}
                placeholder="Father's full name"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Admission Number *
              </label>
              <input
                type="text"
                required
                value={form.admissionNumber}
                onChange={(e) => setForm({ ...form, admissionNumber: e.target.value })}
                placeholder="e.g., ADM-2026-006"
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Mobile Number *
              </label>
              <input
                type="tel"
                required
                value={form.mobileNumber}
                onChange={(e) => setForm({ ...form, mobileNumber: e.target.value })}
                placeholder="10-digit mobile number"
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Class *</label>
              <select
                required
                value={form.classId}
                onChange={(e) => {
                  const cls = classes.find((c) => c.id === e.target.value);
                  setForm({
                    ...form,
                    classId: e.target.value,
                    section: cls?.sections[0] || '',
                  });
                }}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
              >
                <option value="">Select Class</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Section</label>
              {selectedFormClass && selectedFormClass.sections.length > 0 ? (
                <select
                  value={form.section}
                  onChange={(e) => setForm({ ...form, section: e.target.value })}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
                >
                  <option value="">None</option>
                  {selectedFormClass.sections.map((sec) => (
                    <option key={sec} value={sec}>
                      Section {sec}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={form.section}
                  onChange={(e) => setForm({ ...form, section: e.target.value })}
                  placeholder="Optional (e.g., A)"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
                />
              )}
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Admission Date *
              </label>
              <input
                type="date"
                required
                value={form.admissionDate}
                onChange={(e) => setForm({ ...form, admissionDate: e.target.value })}
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Address (optional)
              </label>
              <input
                type="text"
                value={form.address || ''}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                placeholder="Residential address"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setFormModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
            >
              {submitting ? 'Saving...' : editingStudent ? 'Update Student' : 'Add Student'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Transfer Student Modal */}
      <Modal
        open={Boolean(transferTarget)}
        title="Transfer Student Between Classes"
        subtitle={
          transferTarget
            ? `${transferTarget.student.studentName} (${transferTarget.student.admissionNumber})`
            : undefined
        }
        onClose={() => setTransferTarget(null)}
      >
        {transferTarget && (
          <form onSubmit={handleTransferSubmit} className="space-y-4">
            {transferError && (
              <div className="p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
                {transferError}
              </div>
            )}

            <div className="text-sm text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
              Current Class:{' '}
              <strong className="text-slate-900">
                {transferTarget.className}
                {transferTarget.student.section
                  ? ` · Section ${transferTarget.student.section}`
                  : ''}
              </strong>
              <p className="text-xs text-slate-500 mt-1">
                Previous payment records remain permanently preserved after transfer.
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Destination Class
              </label>
              <select
                required
                value={transferClassId}
                onChange={(e) => {
                  const cls = classes.find((c) => c.id === e.target.value);
                  setTransferClassId(e.target.value);
                  setTransferSection(cls?.sections[0] || '');
                }}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Destination Section
              </label>
              {selectedTransferClass && selectedTransferClass.sections.length > 0 ? (
                <select
                  value={transferSection}
                  onChange={(e) => setTransferSection(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">None</option>
                  {selectedTransferClass.sections.map((s) => (
                    <option key={s} value={s}>
                      Section {s}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={transferSection}
                  onChange={(e) => setTransferSection(e.target.value)}
                  placeholder="Optional"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setTransferTarget(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
              >
                {submitting ? 'Transferring...' : 'Confirm Transfer'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Individual Student Profile Modal with Highlighted Name & PDF Download */}
      <Modal
        open={Boolean(activeProfile)}
        title="Student Fee Profile"
        subtitle={
          activeProfile
            ? `Admission No. ${activeProfile.student.admissionNumber} · ${activeProfile.className}${
                activeProfile.student.section ? ` (${activeProfile.student.section})` : ''
              }`
            : undefined
        }
        onClose={() => setProfileStudentId(null)}
        maxWidthClass="max-w-2xl"
      >
        {activeProfile && (
          <div className="space-y-6">
            {/* Highlighted Student Name Banner */}
            <div className="cinematic-banner rounded-xl p-4 sm:p-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-xs text-teal-300 font-medium">Student Name</p>
                <h3 className="text-xl font-bold school-name-highlight mt-0.5">
                  {activeProfile.student.studentName}
                </h3>
                <p className="text-xs text-slate-300 mt-1">
                  S/D of {activeProfile.student.fatherName} · {activeProfile.className}
                  {activeProfile.student.section ? ` (${activeProfile.student.section})` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onDownloadStudentPdf(activeProfile)}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-950 bg-teal-400 hover:bg-teal-300 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <FileDown className="w-4 h-4" />
                Download Complete Fee PDF
              </button>
            </div>

            {/* Student Details Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm pb-5 border-b border-slate-200">
              <div>
                <p className="text-xs text-slate-500">Mobile Number</p>
                <p className="font-mono text-slate-900 mt-0.5 tabular-nums">
                  {activeProfile.student.mobileNumber}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Admission Date</p>
                <p className="font-mono text-slate-900 mt-0.5 tabular-nums">
                  {formatDisplayDate(activeProfile.student.admissionDate)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Student ID</p>
                <p className="font-mono text-xs text-slate-700 mt-0.5 truncate">
                  {activeProfile.student.id}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-3">
                <p className="text-xs text-slate-500">Address</p>
                <p className="text-slate-900 mt-0.5">
                  {activeProfile.student.address || 'Not provided'}
                </p>
              </div>
            </div>

            {/* Fee Summary Row (Total / Paid Jama / Remaining Baki) */}
            <div className="grid grid-cols-3 gap-3 pb-5 border-b border-slate-200">
              <div>
                <p className="text-xs text-slate-500">Total Fee</p>
                <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {formatCurrency(activeProfile.totalFee, currencySymbol)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Paid (Jama)</p>
                <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-emerald-700 mt-1">
                  {formatCurrency(activeProfile.paidFee, currencySymbol)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Remaining (Baki)</p>
                <p className="text-base sm:text-lg font-bold font-mono tabular-nums text-amber-700 mt-1">
                  {formatCurrency(activeProfile.remainingFee, currencySymbol)}
                </p>
              </div>
            </div>

            {/* Student Payment History */}
            <div>
              <h3 className="text-sm font-semibold text-slate-900 mb-3">
                Payment History ({activeProfilePayments.length})
              </h3>
              {activeProfilePayments.length === 0 ? (
                <p className="text-sm text-slate-500 py-3">
                  No payments recorded for this student yet.
                </p>
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="py-2.5 px-3">Date</th>
                        <th className="py-2.5 px-3">Transaction ID</th>
                        <th className="py-2.5 px-3 text-right">Paid</th>
                        <th className="py-2.5 px-3 text-right">Balance After</th>
                        <th className="py-2.5 px-3 text-right">Receipt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeProfilePayments.map((p) => (
                        <tr key={p.transactionId}>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {formatDisplayDate(p.paymentDate)}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-700 whitespace-nowrap">
                            {p.transactionId}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                            {formatCurrency(p.amountPaid, currencySymbol)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {formatCurrency(p.remainingBalance, currencySymbol)}
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onViewReceipt(p)}
                              className="text-teal-700 hover:underline font-medium"
                            >
                              View
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  const target = activeProfile;
                  setProfileStudentId(null);
                  openTransferModal(target);
                }}
                className="px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Transfer Class
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = activeProfile.student.id;
                  setProfileStudentId(null);
                  onCollectFeeForStudent(id);
                }}
                className="px-4 py-2 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800"
              >
                Collect Fee
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
