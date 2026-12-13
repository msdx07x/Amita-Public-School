import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Clock,
  HardDriveDownload,
  History,
  IndianRupee,
  LayoutDashboard,
  Loader2,
  Menu,
  Settings,
  Users,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  FeeBreakdownItem,
  FeeStructure,
  NavigationTab,
  PaymentRecord,
  RestorePreview,
  SchoolClass,
  Student,
  StudentFeeSummary,
} from './types/school';
import {
  DEFAULT_SETTINGS,
  computeClassFeeSummaries,
  computeStudentFeeSummaries,
  loadAllSchoolData,
  type CollectFeeInput,
  type StudentInput,
} from './lib/db';
import { backupManager, type BackupStateSnapshot } from './lib/backupManager';
import { downloadStudentFeeStatementPdf } from './lib/pdfStatement';
import {
  collectFeeWithPasswordAndBackup,
  createClassAndBackup,
  createStudentAndBackup,
  deleteClassAndBackup,
  editClassAndBackup,
  editStudentAndBackup,
  loadSampleSchoolData,
  saveFeeStructureAndBackup,
  setFeeCollectionPasswordAction,
  transferStudentAndBackup,
  updateSettingsAndBackup,
} from './lib/schoolActions';
import { DashboardView } from './components/DashboardView';
import { ClassesView } from './components/ClassesView';
import { StudentsView } from './components/StudentsView';
import { FeeStructureView } from './components/FeeStructureView';
import { FeeCollectionView } from './components/FeeCollectionView';
import { PaymentHistoryView } from './components/PaymentHistoryView';
import { BackupRestoreView } from './components/BackupRestoreView';
import { SettingsView } from './components/SettingsView';
import { ReceiptModal } from './components/ReceiptModal';

interface NavItem {
  id: NavigationTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard },
  { id: 'classes', label: 'Classes', shortLabel: 'Classes', icon: BookOpen },
  { id: 'students', label: 'Students', shortLabel: 'Students', icon: Users },
  { id: 'fee-structure', label: 'Fee Structure', shortLabel: 'Fees', icon: IndianRupee },
  { id: 'fee-collection', label: 'Fee Collection', shortLabel: 'Collect', icon: Wallet },
  { id: 'payment-history', label: 'Payment History', shortLabel: 'History', icon: History },
  { id: 'backup-restore', label: 'Backup & Restore', shortLabel: 'Backup', icon: HardDriveDownload },
  { id: 'settings', label: 'Settings', shortLabel: 'Settings', icon: Settings },
];

const MOBILE_PRIMARY_TABS: NavigationTab[] = [
  'dashboard',
  'students',
  'fee-collection',
  'payment-history',
];

const EASE = [0.16, 1, 0.3, 1] as const;

export default function App() {
  const [activeTab, setActiveTab] = useState<NavigationTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState('');
  const [loadingSample, setLoadingSample] = useState(false);

  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [feeStructures, setFeeStructures] = useState<FeeStructure[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [backupState, setBackupState] = useState<BackupStateSnapshot | null>(null);

  const [preselectedStudentId, setPreselectedStudentId] = useState<string | null>(null);
  const [receiptPayment, setReceiptPayment] = useState<PaymentRecord | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const refreshData = useCallback(async () => {
    try {
      const data = await loadAllSchoolData();
      setClasses(data.classes);
      setStudents(data.students);
      setFeeStructures(data.feeStructures);
      setPayments(data.payments);
      setSettings(data.settings);
      setDbError('');
    } catch (err: unknown) {
      setDbError(err instanceof Error ? err.message : 'Unable to load local IndexedDB database.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    backupManager.init();
    const unsubscribe = backupManager.subscribe((state) => {
      setBackupState(state);
    });
    void refreshData();
    return () => unsubscribe();
  }, [refreshData]);

  const studentSummaries = useMemo(
    () => computeStudentFeeSummaries(classes, students, feeStructures, payments),
    [classes, students, feeStructures, payments]
  );

  const classSummaries = useMemo(
    () => computeClassFeeSummaries(classes, studentSummaries, feeStructures),
    [classes, studentSummaries, feeStructures]
  );

  const totals = useMemo(() => {
    const totalFees = Math.round(studentSummaries.reduce((s, x) => s + x.totalFee, 0) * 100) / 100;
    const totalCollected =
      Math.round(payments.reduce((s, p) => s + p.amountPaid, 0) * 100) / 100;
    const totalRemaining =
      Math.round(studentSummaries.reduce((s, x) => s + x.remainingFee, 0) * 100) / 100;
    return {
      totalClasses: classes.length,
      totalStudents: students.length,
      totalFees,
      totalCollected,
      totalRemaining,
    };
  }, [classes.length, students.length, studentSummaries, payments]);

  const hasCollectionPassword = Boolean(
    settings.feeCollectionPasswordHash && settings.feeCollectionPasswordSalt
  );

  // ---------- Handlers (every mutation auto-triggers encrypted backup) ----------

  async function handleAddClass(input: { name: string; sections: string[] }) {
    const created = await createClassAndBackup(input);
    await refreshData();
    showToast('success', `Class "${created.name}" added and backup queued.`);
  }

  async function handleEditClass(id: string, input: { name: string; sections: string[] }) {
    const updated = await editClassAndBackup(id, input);
    await refreshData();
    showToast('success', `Class "${updated.name}" updated and backup queued.`);
  }

  async function handleDeleteClass(id: string) {
    const res = await deleteClassAndBackup(id);
    await refreshData();
    showToast('success', `Class "${res.deletedClassName}" deleted safely and backup queued.`);
  }

  async function handleAddStudent(input: StudentInput) {
    const stu = await createStudentAndBackup(input);
    await refreshData();
    showToast('success', `Student "${stu.studentName}" enrolled and backup queued.`);
  }

  async function handleEditStudent(id: string, input: StudentInput) {
    const stu = await editStudentAndBackup(id, input);
    await refreshData();
    showToast('success', `Updated details for "${stu.studentName}" and backup queued.`);
  }

  async function handleTransferStudent(
    studentId: string,
    targetClassId: string,
    targetSection: string
  ) {
    const res = await transferStudentAndBackup(studentId, targetClassId, targetSection);
    await refreshData();
    showToast(
      'success',
      `Transferred ${res.student.studentName} to ${res.toClassName} and backup queued.`
    );
  }

  async function handleSaveFeeStructure(input: {
    classId: string;
    totalAnnualFee: number;
    breakdown: FeeBreakdownItem[];
    academicYear: string;
  }) {
    const res = await saveFeeStructureAndBackup(input);
    await refreshData();
    showToast('success', `Fee structure saved for ${res.className} and backup queued.`);
  }

  async function handleCollectFeeWithPassword(
    input: CollectFeeInput,
    collectionPassword: string
  ): Promise<PaymentRecord> {
    const payment = await collectFeeWithPasswordAndBackup(input, collectionPassword);
    await refreshData();
    showToast('success', `Payment ${payment.transactionId} authorized, saved, and backup queued.`);
    return payment;
  }

  async function handleSetCollectionPassword(params: {
    newPassword: string;
    currentPassword?: string;
  }) {
    const updated = await setFeeCollectionPasswordAction(params);
    setSettings(updated);
    await refreshData();
    showToast('success', 'Fee collection password saved securely.');
  }

  async function handleSaveSettings(partial: Partial<AppSettings>) {
    const updated = await updateSettingsAndBackup(partial, true);
    setSettings(updated);
    await refreshData();
    showToast('success', 'Settings saved locally.');
  }

  function handleDownloadStudentPdf(summary: StudentFeeSummary) {
    try {
      const filename = downloadStudentFeeStatementPdf({
        summary,
        payments,
        settings,
      });
      showToast('success', `Downloaded PDF statement: ${filename}`);
    } catch (err: unknown) {
      showToast(
        'error',
        err instanceof Error ? err.message : 'Unable to generate student fee PDF.'
      );
    }
  }

  async function handleLoadSampleData() {
    setLoadingSample(true);
    try {
      await loadSampleSchoolData();
      await refreshData();
      showToast('success', 'Sample students, fee structures, and payments loaded.');
    } catch (err: unknown) {
      showToast('error', err instanceof Error ? err.message : 'Unable to load sample data.');
    } finally {
      setLoadingSample(false);
    }
  }

  async function handleCreateManualBackup() {
    await backupManager.enqueueBackup({
      backupType: 'Manual',
      triggerAction: 'Manual administrator backup',
    });
    await backupManager.notifyListeners();
  }

  async function handleRetryPendingUploads() {
    await backupManager.processUploadQueue({ forceRetryFailed: true });
  }

  async function handleConfirmRestore(
    preview: RestorePreview,
    safetyPassword: string
  ): Promise<{ safetyBackupFilename: string }> {
    const res = await backupManager.performSafeRestore(preview, safetyPassword);
    await refreshData();
    showToast('success', `Database restored from ${preview.filename}.`);
    return res;
  }

  function handleNavigate(tab: NavigationTab) {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function handleCollectForStudent(studentId: string) {
    setPreselectedStudentId(studentId);
    setActiveTab('fee-collection');
  }

  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];
  const overallStatus = backupState?.overallStatus || 'Backup Pending';
  const queuedTotal = (backupState?.pendingCount ?? 0) + (backupState?.failedCount ?? 0);

  function renderBackupStatusIcon(status: typeof overallStatus) {
    if (status === 'Backup Successful') {
      return <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />;
    }
    if (status === 'Uploading') {
      return <Loader2 className="w-4 h-4 text-sky-400 animate-spin shrink-0" />;
    }
    if (status === 'Backup Failed') {
      return <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />;
    }
    return <Clock className="w-4 h-4 text-amber-400 shrink-0" />;
  }

  return (
    <div className="min-h-screen flex bg-[#f4f6fa] text-slate-900">
      {/* Mobile Sidebar Backdrop */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-40 bg-slate-950/60 backdrop-blur-[2px] lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Executive Midnight Navy Left Sidebar (PC fixed 264px + Mobile animated slide-over) */}
      <aside
        className={`no-print fixed lg:sticky top-0 left-0 z-50 lg:z-40 h-screen w-68 lg:w-64 bg-[#0b1220] text-slate-100 border-r border-slate-800/80 flex flex-col transition-transform duration-200 ease-out ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Highlighted School & App Brand Header */}
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-2 shrink-0 cinematic-banner">
          <div className="min-w-0">
            <p className="text-[11px] font-mono tracking-wider text-teal-300/90 uppercase">
              ScholarLedger
            </p>
            <p className="text-sm font-bold tracking-tight school-name-highlight truncate mt-0.5">
              {settings.schoolName}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="Close navigation menu"
            className="lg:hidden p-2 text-slate-400 hover:text-white rounded-lg hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Links with Smooth Spring Active Indicator */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`relative w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active ? 'text-white' : 'text-slate-400 hover:text-slate-100 hover:bg-white/5'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="activeNavIndicator"
                    transition={{ duration: 0.22, ease: EASE }}
                    className="absolute inset-0 rounded-lg bg-white/10 border border-teal-400/25"
                  />
                )}
                <span className="relative z-10 flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${active ? 'text-teal-300' : 'text-slate-500'}`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'backup-restore' && queuedTotal > 0 && (
                  <span className="relative z-10 text-xs font-mono tabular-nums font-semibold text-amber-300">
                    {queuedTotal}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Visible Real Backup Status Footer inside Sidebar */}
        <div className="p-3.5 border-t border-white/10 shrink-0">
          <button
            type="button"
            onClick={() => handleNavigate('backup-restore')}
            className="w-full text-left p-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 transition-colors"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              {renderBackupStatusIcon(overallStatus)}
              <span className="truncate">{overallStatus}</span>
            </div>
            <p className="text-xs text-slate-400 mt-1 truncate">
              {backupState && !backupState.online ? (
                <span className="inline-flex items-center gap-1 text-amber-300">
                  <WifiOff className="w-3 h-3" /> Offline · {queuedTotal} queued
                </span>
              ) : queuedTotal > 0 ? (
                `${queuedTotal} backup(s) awaiting Telegram`
              ) : (
                'IndexedDB · AES-256-GCM'
              )}
            </p>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Top Header Bar (Desktop + Mobile) */}
        <header className="no-print sticky top-0 z-30 h-14 lg:h-16 bg-white/95 backdrop-blur-sm border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-slate-700 hover:text-slate-900 rounded-lg hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-bold text-slate-900 hidden sm:inline truncate max-w-[220px]">
                {settings.schoolName}
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-semibold text-teal-800 truncate">{activeNavMeta.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => handleNavigate('backup-restore')}
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
              title="View automatic Telegram backup queue and logs"
            >
              {renderBackupStatusIcon(overallStatus)}
              <span className="hidden sm:inline">{overallStatus}</span>
              {queuedTotal > 0 && (
                <span className="font-mono tabular-nums text-amber-700">({queuedTotal})</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleNavigate('fee-collection')}
              className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Wallet className="w-3.5 h-3.5 text-teal-300" />
              <span>Collect Fee</span>
            </button>
          </div>
        </header>

        {/* Main Viewport (extra bottom padding on mobile for bottom nav) */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 pb-20 lg:pb-8 max-w-[1380px] w-full mx-auto">
          {dbError && (
            <div className="mb-6 p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-900">
              <strong>Local Database Error:</strong> {dbError}
            </div>
          )}

          {loading ? (
            <div className="py-20 flex flex-col items-center justify-center text-slate-500 gap-3">
              <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
              <p className="text-sm">Opening local offline database...</p>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: EASE }}
              >
                {activeTab === 'dashboard' && (
                  <DashboardView
                    totalClasses={totals.totalClasses}
                    totalStudents={totals.totalStudents}
                    totalFees={totals.totalFees}
                    totalCollected={totals.totalCollected}
                    totalRemaining={totals.totalRemaining}
                    classSummaries={classSummaries}
                    recentPayments={payments}
                    settings={settings}
                    backupState={backupState}
                    loadingSample={loadingSample}
                    onNavigate={handleNavigate}
                    onLoadSampleData={handleLoadSampleData}
                    onViewReceipt={setReceiptPayment}
                    onRetryBackups={handleRetryPendingUploads}
                  />
                )}

                {activeTab === 'classes' && (
                  <ClassesView
                    classSummaries={classSummaries}
                    currencySymbol={settings.currencySymbol}
                    onAddClass={handleAddClass}
                    onEditClass={handleEditClass}
                    onDeleteClass={handleDeleteClass}
                  />
                )}

                {activeTab === 'students' && (
                  <StudentsView
                    classes={classes}
                    studentSummaries={studentSummaries}
                    payments={payments}
                    currencySymbol={settings.currencySymbol}
                    onAddStudent={handleAddStudent}
                    onEditStudent={handleEditStudent}
                    onTransferStudent={handleTransferStudent}
                    onCollectFeeForStudent={handleCollectForStudent}
                    onDownloadStudentPdf={handleDownloadStudentPdf}
                    onViewReceipt={setReceiptPayment}
                  />
                )}

                {activeTab === 'fee-structure' && (
                  <FeeStructureView
                    classSummaries={classSummaries}
                    feeStructures={feeStructures}
                    currencySymbol={settings.currencySymbol}
                    academicYear={settings.academicYear}
                    onSaveFeeStructure={handleSaveFeeStructure}
                  />
                )}

                {activeTab === 'fee-collection' && (
                  <FeeCollectionView
                    studentSummaries={studentSummaries}
                    payments={payments}
                    preselectedStudentId={preselectedStudentId}
                    currencySymbol={settings.currencySymbol}
                    hasCollectionPassword={hasCollectionPassword}
                    onClearPreselected={() => setPreselectedStudentId(null)}
                    onCollectFeeWithPassword={handleCollectFeeWithPassword}
                    onDownloadStudentPdf={handleDownloadStudentPdf}
                    onViewReceipt={setReceiptPayment}
                    onNavigate={handleNavigate}
                  />
                )}

                {activeTab === 'payment-history' && (
                  <PaymentHistoryView
                    payments={payments}
                    currencySymbol={settings.currencySymbol}
                    onViewReceipt={setReceiptPayment}
                  />
                )}

                {activeTab === 'backup-restore' && (
                  <BackupRestoreView
                    settings={settings}
                    backupState={backupState}
                    onCreateManualBackup={handleCreateManualBackup}
                    onRetryPendingUploads={handleRetryPendingUploads}
                    onInspectBackup={(bytes, password, filename) =>
                      backupManager.inspectBackupForRestore(bytes, password, filename)
                    }
                    onConfirmRestore={handleConfirmRestore}
                    onNavigate={handleNavigate}
                  />
                )}

                {activeTab === 'settings' && (
                  <SettingsView
                    settings={settings}
                    backupState={backupState}
                    onSaveSettings={handleSaveSettings}
                    onSetCollectionPassword={handleSetCollectionPassword}
                    onTestTelegram={(chatId) => backupManager.sendTestTelegramMessage(chatId)}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </main>
      </div>

      {/* Compact Mobile Bottom Navigation Bar (keeps sticky chrome minimal & thumb-friendly) */}
      <nav
        aria-label="Mobile navigation"
        className="no-print lg:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-[#0b1220] border-t border-slate-800 grid grid-cols-5"
      >
        {MOBILE_PRIMARY_TABS.map((tabId) => {
          const item = NAV_ITEMS.find((n) => n.id === tabId)!;
          const Icon = item.icon;
          const active = activeTab === tabId;
          return (
            <button
              key={tabId}
              type="button"
              onClick={() => handleNavigate(tabId)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
                active ? 'text-teal-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-full px-1">{item.shortLabel}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
            !MOBILE_PRIMARY_TABS.includes(activeTab)
              ? 'text-teal-300'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Menu className="w-4 h-4" />
          <span>More</span>
        </button>
      </nav>

      {/* Receipt Modal */}
      <ReceiptModal
        payment={receiptPayment}
        schoolName={settings.schoolName}
        academicYear={settings.academicYear}
        currencySymbol={settings.currencySymbol}
        onClose={() => setReceiptPayment(null)}
      />

      {/* Non-blocking Toast Banner */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.2, ease: EASE }}
            role="status"
            aria-live="polite"
            className={`no-print fixed bottom-18 lg:bottom-5 right-4 sm:right-5 left-4 sm:left-auto z-50 sm:max-w-md px-4 py-3 rounded-xl border shadow-xl text-sm flex items-center gap-2.5 ${
              toast.type === 'success'
                ? 'bg-slate-900 border-slate-700 text-white'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span className="flex-1">{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss notification"
              className={
                toast.type === 'success'
                  ? 'text-slate-400 hover:text-white'
                  : 'text-red-500 hover:text-red-800'
              }
            >
              <X className="w-4 h-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
