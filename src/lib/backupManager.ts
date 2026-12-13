import type {
  BackupLogEntry,
  BackupOverallStatus,
  BackupQueueItem,
  RestorePreview,
} from '../types/school';
import { createEncryptedZipBackup, inspectEncryptedBackup } from './archive';
import { buildBackupFilename, generateId } from './compat';
import {
  appendBackupLog,
  exportConsistentSnapshot,
  getAppSettings,
  getBackupQueueItem,
  listBackupLogs,
  listBackupQueue,
  pruneOldUploadedBackups,
  restoreSnapshotAtomically,
  saveBackupQueueItem,
} from './db';

export interface BackupStateSnapshot {
  overallStatus: BackupOverallStatus;
  pendingCount: number;
  failedCount: number;
  uploadingCount: number;
  lastSuccessfulBackupAt?: string;
  lastBackupFilename?: string;
  lastError?: string;
  telegramConfigured: boolean | null;
  online: boolean;
  queue: BackupQueueItem[];
  logs: BackupLogEntry[];
}

type StateListener = (state: BackupStateSnapshot) => void;

export interface TelegramUploadResult {
  ok: boolean;
  messageId?: number;
  error?: string;
}

export type BackupUploader = (
  item: BackupQueueItem,
  chatId: string
) => Promise<TelegramUploadResult>;

const RETRY_DELAYS_MS = [15_000, 30_000, 60_000, 120_000, 300_000];

export function computeOverallBackupStatus(queue: BackupQueueItem[]): {
  overallStatus: BackupOverallStatus;
  pendingCount: number;
  failedCount: number;
  uploadingCount: number;
  lastSuccessfulBackupAt?: string;
  lastBackupFilename?: string;
  lastError?: string;
} {
  let pendingCount = 0;
  let failedCount = 0;
  let uploadingCount = 0;
  let lastSuccessfulBackupAt: string | undefined;
  let lastBackupFilename: string | undefined;
  let lastError: string | undefined;

  for (const item of queue) {
    if (item.status === 'pending') pendingCount += 1;
    else if (item.status === 'uploading') uploadingCount += 1;
    else if (item.status === 'failed') {
      failedCount += 1;
      if (!lastError && item.lastError) lastError = item.lastError;
    } else if (item.status === 'uploaded') {
      if (!lastSuccessfulBackupAt && item.uploadedAt) {
        lastSuccessfulBackupAt = item.uploadedAt;
        lastBackupFilename = item.filename;
      }
    }
  }

  let overallStatus: BackupOverallStatus;
  if (uploadingCount > 0) {
    overallStatus = 'Uploading';
  } else if (failedCount > 0) {
    overallStatus = 'Backup Failed';
  } else if (pendingCount > 0) {
    overallStatus = 'Backup Pending';
  } else if (lastSuccessfulBackupAt) {
    overallStatus = 'Backup Successful';
  } else {
    overallStatus = 'Backup Pending';
  }

  return {
    overallStatus,
    pendingCount,
    failedCount,
    uploadingCount,
    lastSuccessfulBackupAt,
    lastBackupFilename,
    lastError,
  };
}

class BackupManager {
  private listeners = new Set<StateListener>();
  private snapshotChain: Promise<void> = Promise.resolve();
  private activeUploadPromise: Promise<void> | null = null;
  private pendingForceRetry = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private cachedAuthToken: { token: string; expiresAt: number } | null = null;
  private telegramConfigured: boolean | null = null;
  private customUploader: BackupUploader | null = null;
  private initialized = false;

  public setUploaderForTests(uploader: BackupUploader | null): void {
    this.customUploader = uploader;
  }

  public init(): void {
    if (this.initialized) return;
    this.initialized = true;

    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        void this.checkServerTelegramStatus();
        void this.processUploadQueue({ forceRetryFailed: true });
        void this.notifyListeners();
      });
      window.addEventListener('offline', () => {
        void this.notifyListeners();
      });
    }

    void this.recoverInterruptedUploads().then(() => {
      void this.checkServerTelegramStatus();
      void this.processUploadQueue();
      void this.notifyListeners();
    });
  }

  public subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    void this.getState().then(listener).catch(() => {});
    return () => {
      this.listeners.delete(listener);
    };
  }

  public async getState(): Promise<BackupStateSnapshot> {
    const [queue, logs] = await Promise.all([listBackupQueue(), listBackupLogs()]);
    const summary = computeOverallBackupStatus(queue);
    const online = typeof navigator !== 'undefined' ? navigator.onLine : true;

    return {
      ...summary,
      telegramConfigured: this.telegramConfigured,
      online,
      queue,
      logs,
    };
  }

  public async notifyListeners(): Promise<void> {
    const state = await this.getState();
    for (const listener of this.listeners) {
      try {
        listener(state);
      } catch {
        // Ignore subscriber UI error
      }
    }
  }

  private async recoverInterruptedUploads(): Promise<void> {
    const queue = await listBackupQueue();
    for (const item of queue) {
      if (item.status === 'uploading') {
        await saveBackupQueueItem({
          ...item,
          status: 'pending',
          lastError: 'Previous upload interrupted before confirmation. Re-queued safely.',
        });
      }
    }
  }

  private async getAuthorizedToken(): Promise<string> {
    const now = Date.now();
    if (this.cachedAuthToken && this.cachedAuthToken.expiresAt - 15_000 > now) {
      return this.cachedAuthToken.token;
    }

    const res = await fetch('/api/backup/token', {
      method: 'POST',
      headers: {
        'X-Requested-With': 'ScholarLedger',
      },
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(errText || `Failed to authorize backup request (HTTP ${res.status}).`);
    }
    const data = (await res.json()) as { token?: string; expiresInMs?: number };
    if (!data.token) {
      throw new Error('Server did not return a valid backup authorization token.');
    }
    this.cachedAuthToken = {
      token: data.token,
      expiresAt: now + (data.expiresInMs || 5 * 60_000),
    };
    return data.token;
  }

  public async checkServerTelegramStatus(): Promise<{
    configured: boolean;
    defaultChatId: string;
  } | null> {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return null;
    }
    try {
      const res = await fetch('/api/telegram/status', {
        headers: { 'X-Requested-With': 'ScholarLedger' },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { configured: boolean; defaultChatId: string };
      this.telegramConfigured = Boolean(data.configured);
      void this.notifyListeners();
      return data;
    } catch {
      return null;
    }
  }

  public async sendTestTelegramMessage(chatId: string): Promise<{ ok: boolean; message: string }> {
    const token = await this.getAuthorizedToken();
    const res = await fetch('/api/telegram/test', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Requested-With': 'ScholarLedger',
      },
      body: JSON.stringify({ chatId: chatId.trim() }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `Telegram verification failed (HTTP ${res.status}).`);
    }
    this.telegramConfigured = true;
    void this.notifyListeners();
    return {
      ok: true,
      message: data.message || 'Telegram bot verified successfully.',
    };
  }

  /**
   * Queues a serialized consistent snapshot -> ZIP -> AES-256-GCM encryption -> IndexedDB queue
   * so rapid consecutive mutations never drop events or overlap snapshots.
   */
  public enqueueBackup(params: {
    backupType: 'Automatic' | 'Manual' | 'Pre-Restore Safety';
    triggerAction: string;
    passwordOverride?: string;
  }): Promise<BackupQueueItem | null> {
    let resultItem: BackupQueueItem | null = null;
    let caughtError: Error | null = null;

    this.snapshotChain = this.snapshotChain
      .then(async () => {
        const settings = await getAppSettings();

        if (params.backupType === 'Automatic' && !settings.autoBackupEnabled) {
          return;
        }

        const effectivePassword = (params.passwordOverride ?? settings.backupPassword).trim();
        if (effectivePassword.length < 4) {
          const id = generateId('bak');
          const { filename, backupDate, backupTime } = buildBackupFilename();
          await appendBackupLog({
            backupId: id,
            filename,
            backupType: params.backupType,
            triggerAction: params.triggerAction,
            status: 'failed',
            message:
              'Backup skipped: Set a backup encryption password (at least 4 characters) in Settings to enable AES-256-GCM encrypted backups.',
            timestamp: new Date().toISOString(),
          });
          await this.notifyListeners();
          if (params.backupType !== 'Automatic') {
            throw new Error(
              'Please configure a Backup Encryption Password (min 4 characters) in Settings first.'
            );
          }
          return;
        }

        const snapshot = await exportConsistentSnapshot();
        const { filename, backupDate, backupTime } = buildBackupFilename();

        const created = await createEncryptedZipBackup({
          snapshot,
          backupType: params.backupType,
          triggerAction: params.triggerAction,
          backupDate,
          backupTime,
          password: effectivePassword,
        });

        const queueItem: BackupQueueItem = {
          id: generateId('bak'),
          filename,
          backupType: params.backupType,
          triggerAction: params.triggerAction,
          backupDate,
          backupTime,
          createdAt: created.manifest.createdAt,
          sizeBytes: created.encryptedSizeBytes,
          sha256: created.manifest.sha256,
          counts: created.manifest.counts,
          encryptedData: created.encryptedBytes,
          status: 'pending',
          retryCount: 0,
        };

        await saveBackupQueueItem(queueItem);
        await appendBackupLog({
          backupId: queueItem.id,
          filename: queueItem.filename,
          backupType: queueItem.backupType,
          triggerAction: queueItem.triggerAction,
          status: 'created',
          message: `Encrypted snapshot created (${queueItem.counts.students} students, ${queueItem.counts.payments} payments). Queued for Telegram upload.`,
          timestamp: new Date().toISOString(),
        });

        resultItem = queueItem;
        await this.notifyListeners();
        void this.processUploadQueue();
      })
      .catch((err: unknown) => {
        caughtError = err instanceof Error ? err : new Error(String(err));
      });

    return this.snapshotChain.then(() => {
      if (caughtError) {
        throw caughtError;
      }
      return resultItem;
    });
  }

  private async uploadSingleBackupToTelegram(
    item: BackupQueueItem,
    chatId: string
  ): Promise<TelegramUploadResult> {
    if (this.customUploader) {
      return this.customUploader(item, chatId);
    }

    const token = await this.getAuthorizedToken();
    const copy = new Uint8Array(item.encryptedData.byteLength);
    copy.set(item.encryptedData);
    const blob = new Blob([copy], { type: 'application/octet-stream' });

    const formData = new FormData();
    formData.append('backup', blob, item.filename);
    formData.append('filename', item.filename);
    formData.append('backupDate', item.backupDate);
    formData.append('backupTime', item.backupTime);
    formData.append('backupType', item.backupType);
    formData.append('chatId', chatId);

    const res = await fetch('/api/telegram/backup', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'X-Requested-With': 'ScholarLedger',
      },
      body: formData,
    });

    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      messageId?: number;
      error?: string;
      code?: string;
    };

    if (res.status === 401) {
      this.cachedAuthToken = null;
    }
    if (data.code === 'TELEGRAM_NOT_CONFIGURED') {
      this.telegramConfigured = false;
    }

    if (!res.ok || data.ok !== true || typeof data.messageId !== 'number') {
      return {
        ok: false,
        error: data.error || `Telegram upload rejected (HTTP ${res.status}).`,
      };
    }

    this.telegramConfigured = true;
    return {
      ok: true,
      messageId: data.messageId,
    };
  }

  public async processUploadQueue(options?: { forceRetryFailed?: boolean }): Promise<void> {
    if (options?.forceRetryFailed) {
      this.pendingForceRetry = true;
    }

    if (this.activeUploadPromise) {
      await this.activeUploadPromise;
      if (this.pendingForceRetry) {
        return this.processUploadQueue({ forceRetryFailed: true });
      }
      return;
    }

    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    if (!isOnline && !this.customUploader) {
      await this.notifyListeners();
      return;
    }

    const runPass = async () => {
      if (this.retryTimer) {
        clearTimeout(this.retryTimer);
        this.retryTimer = null;
      }

      try {
        const settings = await getAppSettings();
        const chatId = settings.telegramChatId.trim() || '8234089146';

        // Process oldest pending/eligible-failed first (FIFO) so backup order is chronological
        let keepLooping = true;
        let forceThisPass = Boolean(options?.forceRetryFailed || this.pendingForceRetry);
        this.pendingForceRetry = false;

        while (keepLooping) {
          keepLooping = false;
          const queue = await listBackupQueue();
          const now = Date.now();

          const candidates = queue
            .filter((item) => {
              if (item.status === 'pending') return true;
              if (item.status === 'failed') {
                if (forceThisPass) return true;
                if (!item.nextRetryAt) return true;
                return Date.parse(item.nextRetryAt) <= now;
              }
              return false;
            })
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

          if (candidates.length === 0) break;

          for (const candidate of candidates) {
            if (typeof navigator !== 'undefined' && !navigator.onLine && !this.customUploader) {
              break;
            }

            const fresh = await getBackupQueueItem(candidate.id);
            if (!fresh || fresh.status === 'uploaded') continue;

            const uploadingItem: BackupQueueItem = {
              ...fresh,
              status: 'uploading',
              lastAttemptAt: new Date().toISOString(),
            };
            await saveBackupQueueItem(uploadingItem);
            await this.notifyListeners();

            try {
              const result = await this.uploadSingleBackupToTelegram(uploadingItem, chatId);
              if (result.ok && typeof result.messageId === 'number') {
                const uploadedAt = new Date().toISOString();
                await saveBackupQueueItem({
                  ...uploadingItem,
                  status: 'uploaded',
                  uploadedAt,
                  telegramMessageId: result.messageId,
                  lastError: undefined,
                  nextRetryAt: undefined,
                });
                await appendBackupLog({
                  backupId: uploadingItem.id,
                  filename: uploadingItem.filename,
                  backupType: uploadingItem.backupType,
                  triggerAction: uploadingItem.triggerAction,
                  status: 'uploaded',
                  message: `Confirmed uploaded to Telegram (Message #${result.messageId}).`,
                  timestamp: uploadedAt,
                });
                await pruneOldUploadedBackups(30);
              } else {
                throw new Error(result.error || 'Telegram did not confirm delivery.');
              }
            } catch (err: unknown) {
              const message =
                err instanceof Error ? err.message : 'Network error during Telegram upload.';
              const nextRetries = uploadingItem.retryCount + 1;
              const delayMs = RETRY_DELAYS_MS[Math.min(nextRetries - 1, RETRY_DELAYS_MS.length - 1)];
              const stillOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
              const nextStatus: BackupQueueItem['status'] = stillOnline ? 'failed' : 'pending';

              await saveBackupQueueItem({
                ...uploadingItem,
                status: nextStatus,
                retryCount: nextRetries,
                nextRetryAt: new Date(Date.now() + delayMs).toISOString(),
                lastError: message,
              });
              await appendBackupLog({
                backupId: uploadingItem.id,
                filename: uploadingItem.filename,
                backupType: uploadingItem.backupType,
                triggerAction: uploadingItem.triggerAction,
                status: nextStatus,
                message: `Upload attempt #${nextRetries} did not complete: ${message}`,
                timestamp: new Date().toISOString(),
              });
            }

            await this.notifyListeners();
          }

          // Check if new pending items or a new force-retry signal arrived during upload
          const afterQueue = await listBackupQueue();
          const hasPending = afterQueue.some((b) => b.status === 'pending');
          const shouldReRunForce = this.pendingForceRetry;
          if (
            (hasPending || shouldReRunForce) &&
            (typeof navigator === 'undefined' || navigator.onLine || this.customUploader)
          ) {
            keepLooping = true;
            forceThisPass = shouldReRunForce;
            this.pendingForceRetry = false;
          }
        }
      } finally {
        this.activeUploadPromise = null;
        await this.scheduleNextRetryIfNeeded();
        await this.notifyListeners();
      }
    };

    this.activeUploadPromise = runPass();
    await this.activeUploadPromise;
  }

  private async scheduleNextRetryIfNeeded(): Promise<void> {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    const queue = await listBackupQueue();
    const retryable = queue.filter((b) => b.status === 'failed' || b.status === 'pending');
    if (retryable.length === 0) return;

    const now = Date.now();
    let earliest = now + 30_000;
    for (const item of retryable) {
      if (item.nextRetryAt) {
        const ts = Date.parse(item.nextRetryAt);
        if (Number.isFinite(ts)) {
          earliest = Math.min(earliest, Math.max(now + 5_000, ts));
        }
      }
    }

    const delay = Math.max(5_000, earliest - now);
    this.retryTimer = setTimeout(() => {
      void this.processUploadQueue();
    }, delay);
  }

  public async inspectBackupForRestore(
    encryptedBytes: Uint8Array,
    password: string,
    filename: string
  ): Promise<RestorePreview> {
    return inspectEncryptedBackup(encryptedBytes, password, filename);
  }

  /**
   * Safe atomic restore:
   * 1. Creates a mandatory Pre-Restore Safety Backup of the current database.
   * 2. Atomically replaces all domain stores inside a single IndexedDB transaction.
   * 3. Logs the restore event and triggers upload of the safety backup.
   */
  public async performSafeRestore(
    preview: RestorePreview,
    safetyBackupPassword: string
  ): Promise<{ safetyBackupFilename: string }> {
    const trimmedPassword = safetyBackupPassword.trim();
    if (trimmedPassword.length < 4) {
      throw new Error('A valid backup password (min 4 characters) is required to create the pre-restore safety backup.');
    }

    // Step 1: Create mandatory pre-restore safety backup before modifying any data
    const safetyBackup = await this.enqueueBackup({
      backupType: 'Pre-Restore Safety',
      triggerAction: `Safety snapshot before restoring ${preview.filename}`,
      passwordOverride: trimmedPassword,
    });

    if (!safetyBackup) {
      throw new Error('Could not create mandatory pre-restore safety backup. Restore aborted to protect existing data.');
    }

    // Step 2: Atomic all-or-nothing IndexedDB restore
    await restoreSnapshotAtomically(preview.snapshot);

    // Step 3: Record restore in local backup logs
    await appendBackupLog({
      backupId: safetyBackup.id,
      filename: preview.filename,
      backupType: 'Manual',
      triggerAction: `Restored database from ${preview.filename}`,
      status: 'restored',
      message: `Database restored successfully (${preview.snapshot.classes.length} classes, ${preview.snapshot.students.length} students, ${preview.snapshot.payments.length} payments). Pre-restore safety backup saved as ${safetyBackup.filename}.`,
      timestamp: new Date().toISOString(),
    });

    await this.notifyListeners();
    return { safetyBackupFilename: safetyBackup.filename };
  }
}

export const backupManager = new BackupManager();
