import React from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Database,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  UserPlus,
  Wallet,
} from 'lucide-react';
import type {
  AppSettings,
  ClassFeeSummary,
  NavigationTab,
  PaymentRecord,
} from '../types/school';
import type { BackupStateSnapshot } from '../lib/backupManager';
import { formatCurrency, formatDisplayDate, formatDisplayDateTime } from '../lib/compat';

interface DashboardViewProps {
  totalClasses: number;
  totalStudents: number;
  totalFees: number;
  totalCollected: number;
  totalRemaining: number;
  classSummaries: ClassFeeSummary[];
  recentPayments: PaymentRecord[];
  settings: AppSettings;
  backupState: BackupStateSnapshot | null;
  loadingSample: boolean;
  onNavigate: (tab: NavigationTab) => void;
  onLoadSampleData: () => void;
  onViewReceipt: (payment: PaymentRecord) => void;
  onRetryBackups: () => void;
}

const EASE = [0.16, 1, 0.3, 1] as const;

export function DashboardView({
  totalClasses,
  totalStudents,
  totalFees,
  totalCollected,
  totalRemaining,
  classSummaries,
  recentPayments,
  settings,
  backupState,
  loadingSample,
  onNavigate,
  onLoadSampleData,
  onViewReceipt,
  onRetryBackups,
}: DashboardViewProps) {
  const collectionPercent =
    totalFees > 0 ? Math.min(100, Math.round((totalCollected / totalFees) * 1000) / 10) : 0;

  const hasNoStudentsYet = totalStudents === 0 && recentPayments.length === 0;
  const needsBackupPassword = settings.backupPassword.trim().length < 4;
  const needsCollectionPassword = !(
    settings.feeCollectionPasswordHash && settings.feeCollectionPasswordSalt
  );

  const kpiCards = [
    {
      label: 'Total Classes',
      value: String(totalClasses),
      sub: `Academic Year ${settings.academicYear}`,
      valueClass: 'text-slate-900',
    },
    {
      label: 'Total Students',
      value: String(totalStudents),
      sub: 'Active enrollments',
      valueClass: 'text-slate-900',
    },
    {
      label: 'Total Fees',
      value: formatCurrency(totalFees, settings.currencySymbol),
      sub: 'Expected annual total',
      valueClass: 'text-slate-900',
    },
    {
      label: 'Total Collected',
      value: formatCurrency(totalCollected, settings.currencySymbol),
      sub: `${collectionPercent}% collected`,
      valueClass: 'text-emerald-700',
    },
    {
      label: 'Total Remaining',
      value: formatCurrency(totalRemaining, settings.currencySymbol),
      sub: 'Outstanding balance',
      valueClass: 'text-amber-700',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Executive Cinematic Hero Banner with Highlighted School Name */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: EASE }}
        className="cinematic-banner rounded-2xl p-6 sm:p-7 text-white border border-slate-800 shadow-sm overflow-hidden"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="min-w-0 space-y-2">
            <p className="text-xs font-medium text-teal-300/90 tracking-wide">
              Academic Session {settings.academicYear} · Offline IndexedDB Ledger
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight school-name-highlight leading-tight">
              {settings.schoolName}
            </h1>
            <p className="text-sm text-slate-300 max-w-2xl">
              Manage Class 1–12 fee structures, collect password-protected payments, export
              complete student fee PDF statements, and sync encrypted Telegram backups automatically.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('students')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-100 bg-white/10 hover:bg-white/15 border border-white/15 rounded-lg transition-colors whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4 text-teal-300" />
              Manage Students
            </button>
            <button
              type="button"
              onClick={() => onNavigate('fee-collection')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-slate-950 bg-teal-400 hover:bg-teal-300 rounded-lg transition-colors whitespace-nowrap"
            >
              <Wallet className="w-4 h-4" />
              Collect Fee
            </button>
          </div>
        </div>

        {/* Integrated Collection Progress Meter */}
        {totalFees > 0 && (
          <div className="mt-6 pt-5 border-t border-white/10">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs mb-2">
              <span className="text-slate-300">
                Annual Fee Collection ·{' '}
                <strong className="font-mono text-white tabular-nums">
                  {formatCurrency(totalCollected, settings.currencySymbol)}
                </strong>{' '}
                of{' '}
                <strong className="font-mono text-slate-200 tabular-nums">
                  {formatCurrency(totalFees, settings.currencySymbol)}
                </strong>
              </span>
              <span className="font-mono font-semibold tabular-nums text-teal-300">
                {collectionPercent}%
              </span>
            </div>
            <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden">
              <motion.div
                initial={{ scaleX: 0 }}
                animate={{ scaleX: collectionPercent / 100 }}
                transition={{ duration: 0.65, ease: EASE }}
                style={{ transformOrigin: 'left center' }}
                className="h-full w-full bg-gradient-to-r from-teal-400 to-emerald-400 rounded-full"
              />
            </div>
          </div>
        )}
      </motion.section>

      {/* Security Setup Notices (Fee Collection Password & Backup Encryption Password) */}
      {(needsCollectionPassword || needsBackupPassword) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {needsCollectionPassword && (
            <div className="bg-white border border-amber-200 rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Set Fee Collection Password
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Required in Settings so no unauthorized person can collect or add fee payments.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="px-3.5 py-2 text-xs font-semibold text-amber-950 bg-amber-100 hover:bg-amber-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Set Password
              </button>
            </div>
          )}

          {needsBackupPassword && (
            <div className="bg-white border border-slate-200 rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Set Backup Encryption Password
                  </p>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Enables automatic AES-256-GCM encrypted ZIP backups to Telegram on every edit.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Configure
              </button>
            </div>
          )}
        </div>
      )}

      {/* Primary 5 KPI Strip with Staggered Entrance */}
      <section aria-label="Key Financial Metrics">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
          {kpiCards.map((card, index) => (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: index * 0.04, ease: EASE }}
              className={`bg-white border border-slate-200 rounded-xl p-4 sm:p-5 hover:border-slate-300 transition-colors ${
                index === 4 ? 'col-span-2 sm:col-span-1' : ''
              }`}
            >
              <p className="text-xs font-medium text-slate-500">{card.label}</p>
              <p
                className={`text-xl sm:text-2xl font-bold font-mono tabular-nums mt-2 truncate ${card.valueClass}`}
              >
                {card.value}
              </p>
              <p className="text-xs text-slate-500 mt-1 truncate">{card.sub}</p>
            </motion.div>
          ))}
        </div>
      </section>

      {/* Empty Students Onboarding Card (Class 1-12 already ready!) */}
      {hasNoStudentsYet && (
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: EASE }}
          className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 text-center"
        >
          <div className="w-11 h-11 rounded-xl bg-slate-900 text-teal-300 flex items-center justify-center mx-auto mb-4">
            <Database className="w-5 h-5" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900">
            Classes 1 to 12 are pre-configured and ready
          </h2>
          <p className="text-sm text-slate-600 max-w-lg mx-auto mt-1.5">
            Set annual fees in Fee Structure and enroll your first student, or load sample students
            and payments to test PDF fee statements and encrypted Telegram backups right away.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('students')}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors"
            >
              <Plus className="w-4 h-4" />
              Enroll First Student
            </button>
            <button
              type="button"
              disabled={loadingSample}
              onClick={onLoadSampleData}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-50"
            >
              {loadingSample && <Loader2 className="w-4 h-4 animate-spin" />}
              Load Sample Students & Fees
            </button>
          </div>
        </motion.section>
      )}

      {/* Main Content Split: Class-wise Fee Summary + Recent Payments & Telegram Health */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Class-wise Fee Summary */}
        <section className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Class-wise Fee Summary</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Live breakdown across all {totalClasses} classes
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('fee-structure')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
            >
              Manage Fees
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                  <th className="py-3 px-5">Class</th>
                  <th className="py-3 px-4 text-right">Students</th>
                  <th className="py-3 px-4 text-right">Total Fees</th>
                  <th className="py-3 px-4 text-right">Collected</th>
                  <th className="py-3 px-5 text-right">Remaining</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classSummaries.map((row) => (
                  <tr key={row.schoolClass.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3 px-5 font-semibold text-slate-900">
                      {row.schoolClass.name}
                      {row.schoolClass.sections.length > 0 && (
                        <span className="text-xs font-normal text-slate-500 ml-2">
                          ({row.schoolClass.sections.join(', ')})
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {row.studentCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {formatCurrency(row.totalFees, settings.currencySymbol)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 font-medium">
                      {formatCurrency(row.totalCollected, settings.currencySymbol)}
                    </td>
                    <td className="py-3 px-5 text-right font-mono tabular-nums text-amber-700">
                      {formatCurrency(row.totalRemaining, settings.currencySymbol)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Cards */}
          <div className="md:hidden divide-y divide-slate-100">
            {classSummaries.map((row) => (
              <div key={row.schoolClass.id} className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{row.schoolClass.name}</span>
                  <span className="text-xs font-mono text-slate-500">
                    {row.studentCount} student(s)
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <p className="text-slate-400">Total</p>
                    <p className="font-mono tabular-nums text-slate-800 font-medium">
                      {formatCurrency(row.totalFees, settings.currencySymbol)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-400">Collected</p>
                    <p className="font-mono tabular-nums text-emerald-700 font-semibold">
                      {formatCurrency(row.totalCollected, settings.currencySymbol)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-slate-400">Remaining</p>
                    <p className="font-mono tabular-nums text-amber-700 font-medium">
                      {formatCurrency(row.totalRemaining, settings.currencySymbol)}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Right Column: Recent Payments + Backup Status */}
        <div className="xl:col-span-5 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Recent Payments</h2>
                <p className="text-xs text-slate-500 mt-0.5">Latest permanent transactions</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('payment-history')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap shrink-0"
              >
                Full History
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {recentPayments.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No payments recorded yet.{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('fee-collection')}
                  className="text-teal-700 font-semibold hover:underline"
                >
                  Collect a fee
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {recentPayments.slice(0, 6).map((p) => (
                  <li
                    key={p.transactionId}
                    className="px-5 py-3.5 flex items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold student-name-highlight truncate">
                        {p.studentName}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {p.className} · {formatDisplayDate(p.paymentDate)} ·{' '}
                        <span className="font-mono">{p.transactionId}</span>
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-mono font-semibold tabular-nums text-emerald-700">
                        +{formatCurrency(p.amountPaid, settings.currencySymbol)}
                      </p>
                      <button
                        type="button"
                        onClick={() => onViewReceipt(p)}
                        className="text-xs text-slate-500 hover:text-teal-700 underline-offset-2 hover:underline mt-0.5"
                      >
                        Receipt
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Automatic Telegram Backup Health */}
          <section className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Telegram Backup Status</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  AES-256-GCM encrypted ZIP · Chat ID {settings.telegramChatId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('backup-restore')}
                className="text-xs font-semibold text-teal-700 hover:text-teal-900 whitespace-nowrap"
              >
                Open Console
              </button>
            </div>

            <div className="mt-4 pt-4 border-t border-slate-100 space-y-2.5 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Current State</span>
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-900">
                  {backupState?.overallStatus === 'Backup Successful' && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  )}
                  {backupState?.overallStatus === 'Uploading' && (
                    <Loader2 className="w-4 h-4 text-blue-600 animate-spin" />
                  )}
                  {backupState?.overallStatus === 'Backup Pending' && (
                    <Clock className="w-4 h-4 text-amber-600" />
                  )}
                  {backupState?.overallStatus === 'Backup Failed' && (
                    <AlertTriangle className="w-4 h-4 text-red-600" />
                  )}
                  {backupState?.overallStatus || 'Backup Pending'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Queued / Failed</span>
                <span className="font-mono tabular-nums text-slate-900">
                  {backupState?.pendingCount ?? 0} pending · {backupState?.failedCount ?? 0} failed
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Last Confirmed Upload</span>
                <span className="font-mono text-xs tabular-nums text-slate-700">
                  {backupState?.lastSuccessfulBackupAt
                    ? formatDisplayDateTime(backupState.lastSuccessfulBackupAt)
                    : 'Not uploaded yet'}
                </span>
              </div>
            </div>

            {((backupState?.pendingCount ?? 0) > 0 || (backupState?.failedCount ?? 0) > 0) && (
              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                <p className="text-xs text-slate-500 truncate">
                  {backupState?.lastError || 'Pending local backups will auto-upload when online.'}
                </p>
                <button
                  type="button"
                  onClick={onRetryBackups}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry Upload
                </button>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
