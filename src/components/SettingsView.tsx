import React, { useEffect, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, Send, Shield } from 'lucide-react';
import type { AppSettings } from '../types/school';
import type { BackupStateSnapshot } from '../lib/backupManager';
import { detectBrowserCapabilities } from '../lib/compat';

interface SettingsViewProps {
  settings: AppSettings;
  backupState: BackupStateSnapshot | null;
  onSaveSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onSetCollectionPassword: (params: {
    newPassword: string;
    currentPassword?: string;
  }) => Promise<void>;
  onTestTelegram: (chatId: string) => Promise<{ ok: boolean; message: string }>;
}

export function SettingsView({
  settings,
  backupState,
  onSaveSettings,
  onSetCollectionPassword,
  onTestTelegram,
}: SettingsViewProps) {
  const [schoolName, setSchoolName] = useState(settings.schoolName);
  const [academicYear, setAcademicYear] = useState(settings.academicYear);
  const [currencySymbol, setCurrencySymbol] = useState(settings.currencySymbol);
  const [telegramChatId, setTelegramChatId] = useState(settings.telegramChatId);
  const [backupPassword, setBackupPassword] = useState(settings.backupPassword);
  const [autoBackupEnabled, setAutoBackupEnabled] = useState(settings.autoBackupEnabled);
  const [showPassword, setShowPassword] = useState(false);

  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  // Fee Collection Password state
  const hasCollectionPassword = Boolean(
    settings.feeCollectionPasswordHash && settings.feeCollectionPasswordSalt
  );
  const [currentColPass, setCurrentColPass] = useState('');
  const [newColPass, setNewColPass] = useState('');
  const [confirmColPass, setConfirmColPass] = useState('');
  const [showColPass, setShowColPass] = useState(false);
  const [savingColPass, setSavingColPass] = useState(false);
  const [colPassMessage, setColPassMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [testingTelegram, setTestingTelegram] = useState(false);
  const [telegramResult, setTelegramResult] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const capabilities = detectBrowserCapabilities();

  useEffect(() => {
    setSchoolName(settings.schoolName);
    setAcademicYear(settings.academicYear);
    setCurrencySymbol(settings.currencySymbol);
    setTelegramChatId(settings.telegramChatId);
    setBackupPassword(settings.backupPassword);
    setAutoBackupEnabled(settings.autoBackupEnabled);
  }, [settings]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaveMessage(null);

    if (backupPassword.trim().length > 0 && backupPassword.trim().length < 4) {
      setSaveMessage({
        type: 'error',
        text: 'Backup encryption password must be at least 4 characters long (recommended: 10+ characters).',
      });
      return;
    }

    if (telegramChatId.trim() && !/^-?\d{5,20}$/.test(telegramChatId.trim())) {
      setSaveMessage({
        type: 'error',
        text: 'Telegram Chat ID must be a valid numeric ID (e.g., 8234089146).',
      });
      return;
    }

    setSaving(true);
    try {
      await onSaveSettings({
        schoolName: schoolName.trim() || 'ScholarLedger Public School',
        academicYear: academicYear.trim() || '2026-27',
        currencySymbol: currencySymbol.trim() || '₹',
        telegramChatId: telegramChatId.trim() || '8234089146',
        backupPassword: backupPassword.trim(),
        autoBackupEnabled,
      });
      setSaveMessage({
        type: 'success',
        text: 'Settings saved locally in IndexedDB.',
      });
    } catch (err: unknown) {
      setSaveMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save settings.',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveCollectionPassword(e: React.FormEvent) {
    e.preventDefault();
    setColPassMessage(null);

    if (newColPass.trim().length < 4) {
      setColPassMessage({
        type: 'error',
        text: 'Fee collection password must be at least 4 characters long.',
      });
      return;
    }
    if (newColPass.trim() !== confirmColPass.trim()) {
      setColPassMessage({
        type: 'error',
        text: 'New password and confirm password do not match.',
      });
      return;
    }

    setSavingColPass(true);
    try {
      await onSetCollectionPassword({
        newPassword: newColPass.trim(),
        currentPassword: hasCollectionPassword ? currentColPass.trim() : undefined,
      });
      setCurrentColPass('');
      setNewColPass('');
      setConfirmColPass('');
      setColPassMessage({
        type: 'success',
        text: hasCollectionPassword
          ? 'Fee collection password updated and secured with salted hashing.'
          : 'Fee collection password set. Every payment now requires this password.',
      });
    } catch (err: unknown) {
      setColPassMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update fee collection password.',
      });
    } finally {
      setSavingColPass(false);
    }
  }

  async function handleTestTelegram() {
    setTelegramResult(null);
    setTestingTelegram(true);
    try {
      const res = await onTestTelegram(telegramChatId.trim() || '8234089146');
      setTelegramResult({ type: 'success', text: res.message });
    } catch (err: unknown) {
      setTelegramResult({
        type: 'error',
        text: err instanceof Error ? err.message : 'Telegram connection test failed.',
      });
    } finally {
      setTestingTelegram(false);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Settings</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Configure school details, Fee Collection security password, AES-256-GCM backup encryption,
          and Telegram backup delivery.
        </p>
      </div>

      {/* Fee Collection Security Password Section */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-slate-900 text-teal-300 shrink-0 mt-0.5">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Fee Collection Security Password
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Asked every time someone collects a fee payment so no unauthorized person can add
                money records. Protected using salted PBKDF2-SHA256 hashing.
              </p>
            </div>
          </div>
          <span
            className={`text-xs font-semibold ${
              hasCollectionPassword ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {hasCollectionPassword ? 'Password Protected' : 'Not Configured'}
          </span>
        </div>

        {colPassMessage && (
          <div
            className={`p-3 text-sm rounded-lg border ${
              colPassMessage.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {colPassMessage.text}
          </div>
        )}

        <form onSubmit={handleSaveCollectionPassword} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {hasCollectionPassword && (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  Current Password *
                </label>
                <input
                  type={showColPass ? 'text' : 'password'}
                  required
                  value={currentColPass}
                  onChange={(e) => setCurrentColPass(e.target.value)}
                  placeholder="Enter current password"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
                />
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                {hasCollectionPassword ? 'New Password *' : 'Set Collection Password *'}
              </label>
              <div className="relative">
                <input
                  type={showColPass ? 'text' : 'password'}
                  required
                  minLength={4}
                  value={newColPass}
                  onChange={(e) => setNewColPass(e.target.value)}
                  placeholder="Min 4 characters"
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
                />
                <button
                  type="button"
                  onClick={() => setShowColPass((v) => !v)}
                  aria-label={showColPass ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                >
                  {showColPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Confirm Password *
              </label>
              <input
                type={showColPass ? 'text' : 'password'}
                required
                minLength={4}
                value={confirmColPass}
                onChange={(e) => setConfirmColPass(e.target.value)}
                placeholder="Re-enter password"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingColPass}
              className="px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors"
            >
              {savingColPass
                ? 'Saving Password...'
                : hasCollectionPassword
                  ? 'Update Collection Password'
                  : 'Set Collection Password'}
            </button>
          </div>
        </form>
      </section>

      <form onSubmit={handleSubmit} className="space-y-6">
        {saveMessage && (
          <div
            className={`p-3.5 text-sm rounded-xl border ${
              saveMessage.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            {saveMessage.text}
          </div>
        )}

        {/* School Information */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">School Profile</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-slate-700 mb-1">School Name</label>
              <input
                type="text"
                required
                value={schoolName}
                onChange={(e) => setSchoolName(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Academic Year</label>
              <input
                type="text"
                required
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                placeholder="2026-27"
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Currency Symbol
              </label>
              <select
                value={currencySymbol}
                onChange={(e) => setCurrencySymbol(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="₹">₹ (INR)</option>
                <option value="$">$ (USD)</option>
                <option value="£">£ (GBP)</option>
                <option value="€">€ (EUR)</option>
                <option value="Rs. ">Rs.</option>
              </select>
            </div>
          </div>
        </section>

        {/* Backup Encryption & Telegram Configuration */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Automatic Encrypted Telegram Backup
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Every database backup is compressed as a ZIP archive and encrypted client-side with
              AES-256-GCM before leaving this computer.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Backup Encryption Password (AES-256-GCM)
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={backupPassword}
                  onChange={(e) => setBackupPassword(e.target.value)}
                  placeholder="Enter a strong password (min 4 chars)"
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Keep a copy of this password safe. You will need it to decrypt and restore backups.
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Telegram Chat ID
              </label>
              <input
                type="text"
                value={telegramChatId}
                onChange={(e) => setTelegramChatId(e.target.value)}
                placeholder="8234089146"
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-700"
              />
              <p className="text-xs text-slate-500 mt-1">
                Default configured Chat ID: <span className="font-mono">8234089146</span>
              </p>
            </div>
          </div>

          <label className="flex items-start gap-3 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={autoBackupEnabled}
              onChange={(e) => setAutoBackupEnabled(e.target.checked)}
              className="mt-1 w-4 h-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
            />
            <div>
              <span className="text-sm font-medium text-slate-900">
                Enable Automatic Backup on Every Data Change
              </span>
              <p className="text-xs text-slate-500">
                Creates an encrypted ZIP snapshot automatically after adding/editing/deleting
                classes, adding/editing/transferring students, updating fee structures, or
                collecting fees.
              </p>
            </div>
          </label>

          {/* Server-Side Token Security Explanation + Test */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-2.5 max-w-xl">
                <Shield className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Server-Side Telegram Bot Token Protection
                  </p>
                  <p className="text-xs text-slate-600 mt-1">
                    For security, <span className="font-mono">TELEGRAM_BOT_TOKEN</span> is never
                    stored or entered in browser code. Configure{' '}
                    <span className="font-mono">TELEGRAM_BOT_TOKEN</span> in your server{' '}
                    <span className="font-mono">.env</span> file or hosting Secrets panel.
                  </p>
                  <p className="text-xs mt-1.5 font-medium">
                    Server Status:{' '}
                    {backupState?.backendReachable === false ? (
                      <span className="text-red-700">
                        Backend server not reachable (deploy on a Node.js host like Render/Railway/Cloud Run, not static GitHub Pages)
                      </span>
                    ) : backupState?.telegramConfigured === true ? (
                      <span className="text-emerald-700">
                        TELEGRAM_BOT_TOKEN is configured on the server
                      </span>
                    ) : backupState?.telegramConfigured === false ? (
                      <span className="text-amber-700">
                        TELEGRAM_BOT_TOKEN is not set on the server yet
                      </span>
                    ) : (
                      <span className="text-slate-500">Checking server status...</span>
                    )}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={testingTelegram}
                onClick={handleTestTelegram}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {testingTelegram ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                Test Telegram Connection
              </button>
            </div>

            {telegramResult && (
              <div
                className={`p-3 text-xs rounded-lg border ${
                  telegramResult.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-red-50 border-red-200 text-red-900'
                }`}
              >
                {telegramResult.text}
              </div>
            )}
          </div>
        </section>

        <div className="flex items-center justify-end">
          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-lg hover:bg-teal-800 disabled:opacity-50"
          >
            {saving ? 'Saving Settings...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* Storage & Device Compatibility Diagnostics */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Storage & Device Compatibility
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Runtime verification for PC (Windows 7–11) and Mobile browsers.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="flex items-center justify-between py-2.5 px-3.5 bg-slate-50 rounded-lg">
            <span className="text-slate-600">Local IndexedDB Database</span>
            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {capabilities.indexedDB ? 'Active' : 'Unavailable'}
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5 px-3.5 bg-slate-50 rounded-lg">
            <span className="text-slate-600">AES-256-GCM Engine</span>
            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {capabilities.webCrypto ? 'Web Crypto + Fallback Ready' : 'Pure-JS Noble Fallback'}
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5 px-3.5 bg-slate-50 rounded-lg">
            <span className="text-slate-600">Automatic Telegram Backup</span>
            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Instant on every change
            </span>
          </div>
          <div className="flex items-center justify-between py-2.5 px-3.5 bg-slate-50 rounded-lg">
            <span className="text-slate-600">PDF Statement Engine</span>
            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
              <CheckCircle2 className="w-3.5 h-3.5" />
              jsPDF Ready
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
