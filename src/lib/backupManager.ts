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
  backendReachable: boolean | null;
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
  chatId: string,
  backupPassword?: string
) => Promise<TelegramUploadResult>;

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
    overallStatus = 'Uploading';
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
  private backupChain: Promise<void> = Promise.resolve();
  private cachedAuthToken: { token: string; expiresAt: number } | null = null;
  private telegramConfigured: boolean | null = null;
  private backendReachable: boolean | null = null;
  private customUploader: BackupUploader | null = null;
  private initialized = false;

  public setUploaderForTests(uploader: BackupUploader | null): void {
    this.customUploader = uploader;
  }

  public init(): void {
    if (this.initialized) return;
    this.initialized = true;

    void this.checkServerTelegramStatus();
    void this.notifyListeners();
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

    return {
      ...summary,
      telegramConfigured: this.telegramConfigured,
      backendReachable: this.backendReachable,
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
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok) {
      if (res.status === 404 || res.status === 405 || !contentType.includes('application/json')) {
        this.backendReachable = false;
        void this.notifyListeners();
        throw new Error(
          'Backend server (/api/telegram/*) is not running on this host. Deploy on a Node.js host (Render, Railway, Cloud Run, or local PC via npm start) — static GitHub Pages cannot run the Telegram proxy.'
        );
      }
      const errData = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(
        errData.error || `Failed to authorize backup request (HTTP ${res.status}).`
      );
    }
    const data = (await res.json().catch(() => ({}))) as {
      token?: string;
      expiresInMs?: number;
    };
    if (!data.token) {
      this.backendReachable = false;
      void this.notifyListeners();
      throw new Error(
        'Backend server did not return a valid authorization token. Make sure server.ts is running.'
      );
    }
    this.backendReachable = true;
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
    try {
      const res = await fetch('/api/telegram/status', {
        headers: { 'X-Requested-With': 'ScholarLedger' },
      });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        this.backendReachable = false;
        void this.notifyListeners();
        return null;
      }
      const data = (await res.json()) as { configured: boolean; defaultChatId: string };
      this.backendReachable = true;
      this.telegramConfigured = Boolean(data.configured);
      void this.notifyListeners();
      return data;
    } catch {
      this.backendReachable = false;
      void this.notifyListeners();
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

  private async uploadSingleBackupToTelegram(
    item: BackupQueueItem,
    chatId: string,
    backupPassword: string
  ): Promise<TelegramUploadResult> {
    if (this.customUploader) {
      return this.customUploader(item, chatId, backupPassword);
    }

    const token = await this.getAuthorizedToken();
    const copy = new Uint8Array(item.encryptedData.byteLength);
    copy.set(item.encryptedData);
    const blob = new Blob([copy], { type: 'application/octet-stream' });

    const formData = new FormData();
    formData.append('backup', blob, item.filename);
    formData.append('filename', item.filename);
    formData.append('schoolName', item.schoolName || '');
    formData.append('backupPassword', backupPassword);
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

  private async sendItemImmediately(
    item: BackupQueueItem,
    chatId: string,
    backupPassword: string
  ): Promise<BackupQueueItem> {
    const uploadingItem: BackupQueueItem = {
      ...item,
      status: 'uploading',
      lastAttemptAt: new Date().toISOString(),
    };
    await saveBackupQueueItem(uploadingItem);
    await this.notifyListeners();

    try {
      const result = await this.uploadSingleBackupToTelegram(
        uploadingItem,
        chatId,
        backupPassword
      );
      if (result.ok && typeof result.messageId === 'number') {
        const uploadedAt = new Date().toISOString();
        const doneItem: BackupQueueItem = {
          ...uploadingItem,
          status: 'uploaded',
          uploadedAt,
          telegramMessageId: result.messageId,
          lastError: undefined,
          nextRetryAt: undefined,
        };
        await saveBackupQueueItem(doneItem);
        await appendBackupLog({
          backupId: uploadingItem.id,
          filename: uploadingItem.filename,
          backupType: uploadingItem.backupType,
          triggerAction: uploadingItem.triggerAction,
          status: 'uploaded',
          message: `Full backup sent to Telegram immediately (Message #${result.messageId}).`,
          timestamp: uploadedAt,
        });
        await pruneOldUploadedBackups(30);
        await this.notifyListeners();
        return doneItem;
      }
      throw new Error(result.error || 'Telegram did not confirm delivery.');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unable to send backup to Telegram.';
      const failedItem: BackupQueueItem = {
        ...uploadingItem,
        status: 'failed',
        retryCount: uploadingItem.retryCount + 1,
        lastError: message,
      };
      await saveBackupQueueItem(failedItem);
      await appendBackupLog({
        backupId: uploadingItem.id,
        filename: uploadingItem.filename,
        backupType: uploadingItem.backupType,
        triggerAction: uploadingItem.triggerAction,
        status: 'failed',
        message: `Telegram upload failed: ${message}`,
        timestamp: new Date().toISOString(),
      });
      await this.notifyListeners();
      return failedItem;
    }
  }

  public async waitForIdle(): Promise<void> {
    await this.backupChain;
  }

  /**
   * Fires a full encrypted database backup to Telegram immediately in the background
   * (serialized on backupChain so rapid consecutive changes never collide or drop).
   */
  public triggerBackgroundBackup(triggerAction: string): void {
    void this.enqueueBackup({
      backupType: 'Automatic',
      triggerAction,
    }).catch(() => {
      // Errors are logged in backupLogs and reflected in live BackupStateSnapshot
    });
  }

  /**
   * Immediately captures a complete full-database snapshot on every data change,
   * compresses to ZIP, encrypts with AES-256-GCM, and sends straight to Telegram
   * in the background (serialized so rapid consecutive changes never collide).
   */
  public enqueueBackup(params: {
    backupType: 'Automatic' | 'Manual' | 'Pre-Restore Safety';
    triggerAction: string;
    passwordOverride?: string;
  }): Promise<BackupQueueItem | null> {
    let resultItem: BackupQueueItem | null = null;
    let caughtError: Error | null = null;

    this.backupChain = this.backupChain
      .then(async () => {
        const settings = await getAppSettings();

        if (params.backupType === 'Automatic' && !settings.autoBackupEnabled) {
          return;
        }

        const effectivePassword = (params.passwordOverride ?? settings.backupPassword).trim();
        if (effectivePassword.length < 4) {
          const id = generateId('bak');
          const { filename } = buildBackupFilename();
          await appendBackupLog({
            backupId: id,
            filename,
            backupType: params.backupType,
            triggerAction: params.triggerAction,
            status: 'failed',
            message:
              'Backup password not set: Add a Backup Encryption Password (min 4 chars) in Settings so full backups send to Telegram automatically.',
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
        const { filename, backupDate, backupTime } = buildBackupFilename(
          new Date(),
          snapshot.schoolName
        );

        const created = await createEncryptedZipBackup({
          snapshot,
          backupType: params.backupType,
          triggerAction: params.triggerAction,
          backupDate,
          backupTime,
          password: effectivePassword,
        });

        const item: BackupQueueItem = {
          id: generateId('bak'),
          filename,
          schoolName: snapshot.schoolName,
          backupType: params.backupType,
          triggerAction: params.triggerAction,
          backupDate,
          backupTime,
          createdAt: created.manifest.createdAt,
          sizeBytes: created.encryptedSizeBytes,
          sha256: created.manifest.sha256,
          counts: created.manifest.counts,
          encryptedData: created.encryptedBytes,
          status: 'uploading',
          retryCount: 0,
        };

        await saveBackupQueueItem(item);
        await appendBackupLog({
          backupId: item.id,
          filename: item.filename,
          backupType: item.backupType,
          triggerAction: item.triggerAction,
          status: 'uploading',
          message: `Created full database backup for ${snapshot.schoolName} (${item.counts.classes} classes, ${item.counts.students} students, ${item.counts.payments} payments). Sending directly to Telegram...`,
          timestamp: new Date().toISOString(),
        });

        const chatId = settings.telegramChatId.trim() || '8234089146';
        resultItem = await this.sendItemImmediately(item, chatId, effectivePassword);
      })
      .catch((err: unknown) => {
        caughtError = err instanceof Error ? err : new Error(String(err));
      });

    return this.backupChain.then(() => {
      if (caughtError) {
        throw caughtError;
      }
      return resultItem;
    });
  }

  /**
   * Manually resends any failed backups directly to Telegram.
   */
  public async retryFailedUploads(): Promise<void> {
    this.backupChain = this.backupChain.then(async () => {
      const settings = await getAppSettings();
      const chatId = settings.telegramChatId.trim() || '8234089146';
      const fallbackPassword = settings.backupPassword.trim();
      const queue = await listBackupQueue();

      const failedOrPending = queue
        .filter((item) => item.status === 'failed' || item.status === 'pending')
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

      for (const candidate of failedOrPending) {
        const fresh = await getBackupQueueItem(candidate.id);
        if (!fresh || fresh.status === 'uploaded') continue;
        const itemWithSchool = fresh.schoolName
          ? fresh
          : { ...fresh, schoolName: settings.schoolName };
        await this.sendItemImmediately(itemWithSchool, chatId, fallbackPassword);
      }
    });

    await this.backupChain;
  }

  // Backward-compatible alias
  public async processUploadQueue(): Promise<void> {
    return this.retryFailedUploads();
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
   * 1. Creates and sends a mandatory Pre-Restore Safety Backup of the current database.
   * 2. Atomically replaces all domain stores inside a single IndexedDB transaction.
   * 3. Logs the restore event and immediately sends a fresh post-restore full backup to Telegram.
   */
  public async performSafeRestore(
    preview: RestorePreview,
    safetyBackupPassword: string
  ): Promise<{ safetyBackupFilename: string }> {
    const trimmedPassword = safetyBackupPassword.trim();
    if (trimmedPassword.length < 4) {
      throw new Error(
        'A valid backup password (min 4 characters) is required to create the pre-restore safety backup.'
      );
    }

    const safetyBackup = await this.enqueueBackup({
      backupType: 'Pre-Restore Safety',
      triggerAction: `Safety snapshot before restoring ${preview.filename}`,
      passwordOverride: trimmedPassword,
    });

    if (!safetyBackup) {
      throw new Error(
        'Could not create mandatory pre-restore safety backup. Restore aborted to protect existing data.'
      );
    }

    await restoreSnapshotAtomically(preview.snapshot);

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
    this.triggerBackgroundBackup(`Post-restore full backup (${preview.filename})`);
    return { safetyBackupFilename: safetyBackup.filename };
  }
}

export const backupManager = new BackupManager();
