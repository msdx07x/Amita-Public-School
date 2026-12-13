export type NavigationTab =
  | 'dashboard'
  | 'classes'
  | 'students'
  | 'fee-structure'
  | 'fee-collection'
  | 'payment-history'
  | 'backup-restore'
  | 'settings';

export interface SchoolClass {
  id: string;
  name: string;
  nameLower: string;
  sections: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Student {
  id: string;
  studentName: string;
  fatherName: string;
  admissionNumber: string;
  admissionNumberLower: string;
  mobileNumber: string;
  classId: string;
  section: string;
  admissionDate: string; // YYYY-MM-DD
  address?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FeeBreakdownItem {
  label: string;
  amount: number;
}

export interface FeeStructure {
  classId: string;
  totalAnnualFee: number;
  breakdown: FeeBreakdownItem[];
  academicYear: string;
  updatedAt: string;
}

export interface PaymentRecord {
  transactionId: string;
  idempotencyKey: string;
  studentId: string;
  studentName: string;
  admissionNumber: string;
  classId: string;
  className: string;
  section: string;
  amountPaid: number;
  paymentDate: string; // YYYY-MM-DD
  previousBalance: number;
  remainingBalance: number;
  paymentMode: 'Cash' | 'Bank Transfer' | 'UPI' | 'Cheque' | 'Card';
  remarks?: string;
  createdAt: string;
}

export interface AppSettings {
  schoolName: string;
  academicYear: string;
  currencySymbol: string;
  telegramChatId: string;
  backupPassword: string;
  autoBackupEnabled: boolean;
  feeCollectionPasswordHash?: string;
  feeCollectionPasswordSalt?: string;
  defaultClassesSeeded?: boolean;
  updatedAt: string;
}

export interface DatabaseSnapshot {
  schemaVersion: number;
  exportedAt: string;
  schoolName: string;
  classes: SchoolClass[];
  students: Student[];
  feeStructures: FeeStructure[];
  payments: PaymentRecord[];
  settings: Omit<AppSettings, 'backupPassword' | 'feeCollectionPasswordHash' | 'feeCollectionPasswordSalt'>;
}

export interface BackupManifest {
  format: 'ScholarLedgerBackup';
  formatVersion: number;
  schemaVersion: number;
  backupType: 'Automatic' | 'Manual' | 'Pre-Restore Safety';
  triggerAction: string;
  backupDate: string; // YYYY-MM-DD
  backupTime: string; // HH:mm:ss
  createdAt: string;
  schoolName: string;
  sha256: string;
  counts: {
    classes: number;
    students: number;
    feeStructures: number;
    payments: number;
  };
  totals: {
    totalCollected: number;
  };
}

export type BackupItemStatus = 'pending' | 'uploading' | 'uploaded' | 'failed';

export type BackupOverallStatus =
  | 'Backup Successful'
  | 'Backup Pending'
  | 'Uploading'
  | 'Backup Failed';

export interface BackupQueueItem {
  id: string;
  filename: string;
  schoolName?: string;
  backupType: 'Automatic' | 'Manual' | 'Pre-Restore Safety';
  triggerAction: string;
  backupDate: string;
  backupTime: string;
  createdAt: string;
  sizeBytes: number;
  sha256: string;
  counts: {
    classes: number;
    students: number;
    feeStructures: number;
    payments: number;
  };
  encryptedData: Uint8Array;
  status: BackupItemStatus;
  retryCount: number;
  nextRetryAt?: string;
  lastAttemptAt?: string;
  uploadedAt?: string;
  telegramMessageId?: number;
  lastError?: string;
}

export interface BackupLogEntry {
  id: string;
  backupId: string;
  filename: string;
  backupType: 'Automatic' | 'Manual' | 'Pre-Restore Safety';
  triggerAction: string;
  status: 'created' | 'pending' | 'uploading' | 'uploaded' | 'failed' | 'restored';
  message: string;
  timestamp: string;
}

export interface RestorePreview {
  filename: string;
  manifest: BackupManifest;
  snapshot: DatabaseSnapshot;
  checksumVerified: boolean;
  warnings: string[];
}

export interface StudentFeeSummary {
  student: Student;
  className: string;
  totalFee: number;
  paidFee: number;
  remainingFee: number;
  paymentCount: number;
  lastPaymentDate?: string;
  status: 'Paid' | 'Partial' | 'Unpaid' | 'No Fee Set';
}

export interface ClassFeeSummary {
  schoolClass: SchoolClass;
  studentCount: number;
  annualFeePerStudent: number;
  totalFees: number;
  totalCollected: number;
  totalRemaining: number;
}
