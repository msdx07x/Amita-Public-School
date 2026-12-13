/**
 * Browser compatibility helpers designed for Windows 7, 8, 8.1, 10, and 11 browsers
 * (Chrome 80+, Edge 88+, Firefox 78+ ESR) as well as offline/non-HTTPS contexts.
 */

export function getRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
    return bytes;
  }
  throw new Error('Cryptographically secure random number generator is unavailable in this browser.');
}

export function generateId(prefix: string): string {
  if (typeof globalThis !== 'undefined' && globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return `${prefix}_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  const bytes = getRandomBytes(8);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

export function generateTransactionId(paymentDate: string): string {
  const datePart = paymentDate.replace(/[^0-9]/g, '').slice(0, 8) || formatLocalDate(new Date()).replace(/-/g, '');
  const bytes = getRandomBytes(4);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return `TXN-${datePart}-${hex.toUpperCase()}`;
}

export function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

export function formatLocalDate(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function formatLocalTime(date: Date = new Date()): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

let lastFilenameStamp = '';
let filenameSequence = 0;

export function sanitizeSchoolSlug(schoolName?: string): string {
  if (!schoolName) return '';
  return schoolName
    .trim()
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

export function buildBackupFilename(
  date: Date = new Date(),
  schoolName?: string
): {
  filename: string;
  backupDate: string;
  backupTime: string;
} {
  const backupDate = formatLocalDate(date);
  const hours = pad2(date.getHours());
  const minutes = pad2(date.getMinutes());
  const seconds = pad2(date.getSeconds());
  const backupTime = `${hours}:${minutes}:${seconds}`;
  const stamp = `${backupDate}_${hours}-${minutes}-${seconds}`;

  if (stamp === lastFilenameStamp) {
    filenameSequence += 1;
  } else {
    lastFilenameStamp = stamp;
    filenameSequence = 0;
  }

  const slug = sanitizeSchoolSlug(schoolName);
  const schoolSegment = slug ? `${slug}_` : '';
  const suffix = filenameSequence > 0 ? `_${pad2(filenameSequence)}` : '';
  return {
    filename: `SchoolBackup_${schoolSegment}${stamp}${suffix}.zip.enc`,
    backupDate,
    backupTime,
  };
}

export function formatCurrency(amount: number, symbol = '₹'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    const formatted = new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(safe);
    return `${symbol}${formatted}`;
  } catch {
    return `${symbol}${safe.toFixed(2)}`;
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDisplayDate(isoOrDate: string): string {
  if (!isoOrDate) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoOrDate);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    const dt = new Date(year, month, day);
    try {
      return new Intl.DateTimeFormat('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      }).format(dt);
    } catch {
      return `${match[3]}-${match[2]}-${match[1]}`;
    }
  }
  const dt = new Date(isoOrDate);
  if (Number.isNaN(dt.getTime())) return isoOrDate;
  return dt.toLocaleDateString();
}

export function formatDisplayDateTime(iso: string): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(dt);
  } catch {
    return dt.toLocaleString();
  }
}

export interface BrowserCapabilities {
  indexedDB: boolean;
  webCrypto: boolean;
  softwareCryptoFallback: boolean;
  persistentStorage: boolean;
}

export function detectBrowserCapabilities(): BrowserCapabilities {
  const hasWindow = typeof window !== 'undefined';
  const hasCryptoSubtle =
    typeof globalThis !== 'undefined' &&
    Boolean(globalThis.crypto && globalThis.crypto.subtle && typeof globalThis.crypto.subtle.encrypt === 'function');

  return {
    indexedDB: typeof globalThis !== 'undefined' && 'indexedDB' in globalThis && Boolean(globalThis.indexedDB),
    webCrypto: hasCryptoSubtle,
    softwareCryptoFallback: true,
    persistentStorage: hasWindow && Boolean(navigator.storage && typeof navigator.storage.persist === 'function'),
  };
}

export function triggerFileDownload(data: Uint8Array, filename: string, mimeType = 'application/octet-stream'): void {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const blob = new Blob([copy], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  setTimeout(() => {
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }, 1500);
}
