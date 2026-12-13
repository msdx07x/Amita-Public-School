import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { AppSettings, BackupQueueItem, NavigationTab, RestorePreview } from '../types/school';
import type { BackupStateSnapshot } from '../lib/backupManager';
import {
  formatBytes,
  formatCurrency,
  formatDisplayDateTime,
  triggerFileDownload,
} from '../lib/compat';
import { Modal } from './Modal';

interface BackupRestoreViewProps {
  settings: AppSettings;
  backupState: BackupStateSnapshot | null;
  onCreateManualBackup: () => Promise<void>;
  onRetryPendingUploads: () => Promise<void>;
  onInspectBackup: (bytes: Uint8Array, password: string, filename: string) => Promise<RestorePreview>;
  onConfirmRestore: (preview: RestorePreview, safetyPassword: string) => Promise<{ safetyBackupFilename: string }>;
  onNavigate: (tab: NavigationTab) => void;
}

export function BackupRestoreView({
  settings,
  backupState,
  onCreateManualBackup,
  onRetryPendingUploads,
  onInspectBackup,
  onConfirmRestore,
  onNavigate,
}: BackupRestoreViewProps) {
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [actionMessage, setActionMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Restore state
  const [selectedFile, setSelectedFile] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [restorePassword, setRestorePassword] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [restoreError, setRestoreError] = useState('');
  const [restorePreview, setRestorePreview] = useState<RestorePreview | null>(null);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);

  async function handleManualBackup() {
    setActionMessage(null);
    setCreatingBackup(true);
    try {
      await onCreateManualBackup();
      setActionMessage({
        type: 'success',
        text: 'Encrypted ZIP backup created and added to the Telegram upload queue.',
      });
    } catch (err: unknown) {
      setActionMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to create manual backup.',
      });
    } finally {
      setCreatingBackup(false);
    }
  }

  async function handleRetryAll() {
    setActionMessage(null);
    setRetrying(true);
    try {
      await onRetryPendingUploads();
    } finally {
      setRetrying(false);
    }
  }

  function handleFilePicked(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoreError('');
    setRestorePreview(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) {
        setSelectedFile({
          name: file.name,
          bytes: new Uint8Array(reader.result),
        });
      }
    };
    reader.onerror = () => {
      setRestoreError('Failed to read the selected backup file.');
    };
    reader.readAsArrayBuffer(file);
  }

  function handleSelectLocalSnapshot(item: BackupQueueItem) {
    setSelectedFile({
      name: item.filename,
      bytes: item.encryptedData,
    });
    setRestorePreview(null);
    setRestoreError('');
  }

  async function handleValidateBackup(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedFile) {
      setRestoreError('Select an encrypted .zip.enc backup file first.');
      return;
    }
    setRestoreError('');
    setRestorePreview(null);
    setInspecting(true);
    try {
      const preview = await onInspectBackup(selectedFile.bytes, restorePassword, selectedFile.name);
      setRestorePreview(preview);
    } catch (err: unknown) {
      setRestoreError(err instanceof Error ? err.message : 'Backup validation failed.');
    } finally {
      setInspecting(false);
    }
  }

  async function handleExecuteRestore() {
    if (!restorePreview) return;
    setRestoreError('');
    setRestoring(true);
    try {
      const safetyPass = settings.backupPassword.trim() || restorePassword.trim();
      const res = await onConfirmRestore(restorePreview, safetyPass);
      setConfirmModalOpen(false);
      setRestorePreview(null);
      setSelectedFile(null);
      setRestorePassword('');
      setActionMessage({
        type: 'success',
        text: `Database restored cleanly from ${restorePreview.filename}. Pre-restore safety backup saved as ${res.safetyBackupFilename}.`,
      });
    } catch (err: unknown) {
      setRestoreError(err instanceof Error ? err.message : 'Restore failed.');
      setConfirmModalOpen(false);
    } finally {
      setRestoring(false);
    }
  }

  const queue = backupState?.queue || [];
  const logs = backupState?.logs || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Backup & Restore</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Automatic AES-256-GCM encrypted ZIP snapshots queued offline and delivered to your
            private Telegram bot.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={retrying}
            onClick={handleRetryAll}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${retrying ? 'animate-spin' : ''}`} />
            Sync Pending Uploads
          </button>
          <button
            type="button"
            disabled={creatingBackup}
            onClick={handleManualBackup}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
          >
            {creatingBackup ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Lock className="w-4 h-4" />
            )}
            Create Backup Now
          </button>
        </div>
      </div>

      {actionMessage && (
        <div
          className={`p-4 rounded-xl border text-sm ${
            actionMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {actionMessage.text}
        </div>
      )}

      {/* Status Overview Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Backup Status</p>
          <div className="mt-2 flex items-center gap-2 text-base font-semibold text-slate-900">
            {backupState?.overallStatus === 'Backup Successful' && (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            {backupState?.overallStatus === 'Uploading' && (
              <Loader2 className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
            )}
            {backupState?.overallStatus === 'Backup Pending' && (
              <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            )}
            {backupState?.overallStatus === 'Backup Failed' && (
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            )}
            <span>{backupState?.overallStatus || 'Backup Pending'}</span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {backupState?.online ? (
              <span className="inline-flex items-center gap-1 text-emerald-700">
                <Wifi className="w-3.5 h-3.5" /> Network online
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-amber-700">
                <WifiOff className="w-3.5 h-3.5" /> Offline mode (queue active)
              </span>
            )}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Pending & Failed Queue</p>
          <p className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-2">
            {(backupState?.pendingCount ?? 0) + (backupState?.failedCount ?? 0)}
          </p>
          <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
            {backupState?.pendingCount ?? 0} pending · {backupState?.failedCount ?? 0} failed
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Telegram Proxy</p>
          <p className="text-base font-semibold text-slate-900 mt-2">
            {backupState?.telegramConfigured === true
              ? 'Bot Token Configured'
              : backupState?.telegramConfigured === false
                ? 'Bot Token Not Set'
                : 'Offline / Checking'}
          </p>
          <p className="text-xs text-slate-500 mt-1 font-mono">
            Chat ID: {settings.telegramChatId || '8234089146'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <p className="text-xs font-medium text-slate-500">Encryption Standard</p>
          <p className="text-base font-semibold text-slate-900 mt-2">AES-256-GCM + ZIP</p>
          <p className="text-xs text-slate-500 mt-1">
            {settings.backupPassword.trim().length >= 4 ? (
              'Password active · Auto-backup on'
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="text-amber-700 font-medium hover:underline"
              >
                Set encryption password in Settings
              </button>
            )}
          </p>
        </div>
      </div>

      {/* Restore Encrypted Backup Section */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Restore Encrypted Backup</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Select a <span className="font-mono">.zip.enc</span> backup file (from disk or Telegram)
            and enter the backup password. Integrity and SHA-256 checksums are verified before any
            data is modified, and a pre-restore safety backup is created automatically.
          </p>
        </div>

        <form onSubmit={handleValidateBackup} className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
          <div className="lg:col-span-5">
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Encrypted Backup File (.zip.enc)
            </label>
            <label className="flex items-center justify-between gap-3 px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-slate-50 hover:bg-slate-100 cursor-pointer transition-colors">
              <span className="truncate text-slate-700 font-mono text-xs">
                {selectedFile ? selectedFile.name : 'Choose SchoolBackup_*.zip.enc file...'}
              </span>
              <Upload className="w-4 h-4 text-slate-500 shrink-0" />
              <input
                type="file"
                accept=".enc,.zip.enc"
                onChange={handleFilePicked}
                className="hidden"
              />
            </label>
          </div>

          <div className="lg:col-span-4">
            <label
              htmlFor="restore-password"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Backup Password
            </label>
            <input
              id="restore-password"
              type="password"
              required
              value={restorePassword}
              onChange={(e) => setRestorePassword(e.target.value)}
              placeholder="Enter AES-256-GCM password"
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
            />
          </div>

          <div className="lg:col-span-3">
            <button
              type="submit"
              disabled={inspecting || !selectedFile}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
            >
              {inspecting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              Validate Backup
            </button>
          </div>
        </form>

        {restoreError && (
          <div className="p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
            {restoreError}
          </div>
        )}

        {restorePreview && (
          <div className="border border-emerald-200 bg-emerald-50/50 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-emerald-950 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  Backup Integrity Verified (AES-256-GCM + SHA-256 Match)
                </p>
                <p className="text-xs text-slate-600 mt-1">
                  File: <span className="font-mono">{restorePreview.filename}</span> · School:{' '}
                  <strong>{restorePreview.manifest.schoolName}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfirmModalOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                Restore This Backup
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-3 border-t border-emerald-200/70 text-xs">
              <div>
                <p className="text-slate-500">Backup Date & Time</p>
                <p className="font-mono font-semibold text-slate-900 mt-0.5">
                  {restorePreview.manifest.backupDate} {restorePreview.manifest.backupTime}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Classes</p>
                <p className="font-mono font-semibold text-slate-900 mt-0.5">
                  {restorePreview.manifest.counts.classes}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Students</p>
                <p className="font-mono font-semibold text-slate-900 mt-0.5">
                  {restorePreview.manifest.counts.students}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Payments</p>
                <p className="font-mono font-semibold text-slate-900 mt-0.5">
                  {restorePreview.manifest.counts.payments}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Collected in Snapshot</p>
                <p className="font-mono font-semibold text-emerald-800 mt-0.5">
                  {formatCurrency(restorePreview.manifest.totals.totalCollected, settings.currencySymbol)}
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Local Backup Queue Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">
            Encrypted Backup Queue & Local Snapshots ({queue.length})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Every change generates an encrypted snapshot saved in IndexedDB. Failed or offline
            backups remain safely queued until Telegram confirms delivery.
          </p>
        </div>

        {queue.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No encrypted backups created yet. Set your backup password in Settings and make a change
            or click &ldquo;Create Backup Now&rdquo;.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                  <th className="py-3 px-5">Filename & Trigger</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Date & Time</th>
                  <th className="py-3 px-4 text-right">Size</th>
                  <th className="py-3 px-4">Telegram Status</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {queue.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-5">
                      <p className="font-mono text-xs font-semibold text-slate-900">
                        {item.filename}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {item.triggerAction} · {item.counts.students} students ·{' '}
                        {item.counts.payments} payments
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {item.backupType}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                      {item.backupDate} {item.backupTime}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                      {formatBytes(item.sizeBytes)}
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      {item.status === 'uploaded' && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Uploaded (Msg #{item.telegramMessageId})
                        </span>
                      )}
                      {item.status === 'uploading' && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-blue-700">
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          Uploading...
                        </span>
                      )}
                      {item.status === 'pending' && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                          <Clock className="w-3.5 h-3.5" />
                          Pending upload
                        </span>
                      )}
                      {item.status === 'failed' && (
                        <div>
                          <span className="inline-flex items-center gap-1.5 font-medium text-red-700">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            Failed (retry #{item.retryCount})
                          </span>
                          {item.lastError && (
                            <p className="text-xs text-red-600 mt-0.5 max-w-xs truncate" title={item.lastError}>
                              {item.lastError}
                            </p>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleSelectLocalSnapshot(item)}
                          className="text-xs font-medium text-slate-700 hover:text-teal-700"
                        >
                          Select to Restore
                        </button>
                        <span className="text-slate-300">·</span>
                        <button
                          type="button"
                          onClick={() => triggerFileDownload(item.encryptedData, item.filename)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-900"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Download
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Local Backup Logs */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">Local Backup Activity Log</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Persistent local audit trail of backup creation, delivery attempts, and restores.
          </p>
        </div>
        {logs.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">No backup activity logged yet.</div>
        ) : (
          <ul className="divide-y divide-slate-100 max-h-80 overflow-y-auto text-xs">
            {logs.slice(0, 40).map((log) => (
              <li key={log.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-slate-800">{log.filename}</span>
                  <span className="text-slate-400 mx-1.5">·</span>
                  <span className="text-slate-700">{log.message}</span>
                </div>
                <span className="font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
                  {formatDisplayDateTime(log.timestamp)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Restore Confirmation Modal */}
      <Modal
        open={confirmModalOpen}
        title="Confirm Atomic Database Restore"
        subtitle={restorePreview?.filename}
        onClose={() => setConfirmModalOpen(false)}
      >
        {restorePreview && (
          <div className="space-y-4">
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-950">
              <p className="font-semibold">Before restoring, a safety backup will be created</p>
              <p className="mt-1 text-xs text-amber-900">
                Your current local database will first be zipped, encrypted, and saved as a
                Pre-Restore Safety Backup. Then all classes, students, fee structures, and payment
                history will be replaced atomically inside a single database transaction.
              </p>
            </div>

            <div className="text-sm text-slate-700 space-y-1.5">
              <p>
                Backup Date:{' '}
                <strong className="font-mono">
                  {restorePreview.manifest.backupDate} {restorePreview.manifest.backupTime}
                </strong>
              </p>
              <p>
                Records to restore:{' '}
                <strong>
                  {restorePreview.manifest.counts.classes} classes,{' '}
                  {restorePreview.manifest.counts.students} students,{' '}
                  {restorePreview.manifest.counts.feeStructures} fee structures,{' '}
                  {restorePreview.manifest.counts.payments} payments
                </strong>
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                disabled={restoring}
                onClick={() => setConfirmModalOpen(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={handleExecuteRestore}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
              >
                {restoring && <Loader2 className="w-4 h-4 animate-spin" />}
                {restoring ? 'Creating Safety Backup & Restoring...' : 'Create Safety Backup & Restore'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
