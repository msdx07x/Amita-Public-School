import JSZip from 'jszip';
import type {
  BackupManifest,
  DatabaseSnapshot,
  FeeStructure,
  PaymentRecord,
  RestorePreview,
  SchoolClass,
  Student,
} from '../types/school';
import { decryptBackupBytes, encryptBackupBytes, sha256Hex } from './crypto';

export interface CreatedEncryptedBackup {
  encryptedBytes: Uint8Array;
  zipSizeBytes: number;
  encryptedSizeBytes: number;
  manifest: BackupManifest;
}

export async function createEncryptedZipBackup(params: {
  snapshot: DatabaseSnapshot;
  backupType: 'Automatic' | 'Manual' | 'Pre-Restore Safety';
  triggerAction: string;
  backupDate: string;
  backupTime: string;
  password: string;
}): Promise<CreatedEncryptedBackup> {
  const databaseJson = JSON.stringify(params.snapshot, null, 2);
  const checksum = await sha256Hex(databaseJson);

  const totalCollected = params.snapshot.payments.reduce((sum, p) => sum + (Number(p.amountPaid) || 0), 0);

  const manifest: BackupManifest = {
    format: 'ScholarLedgerBackup',
    formatVersion: 1,
    schemaVersion: params.snapshot.schemaVersion,
    backupType: params.backupType,
    triggerAction: params.triggerAction,
    backupDate: params.backupDate,
    backupTime: params.backupTime,
    createdAt: new Date().toISOString(),
    schoolName: params.snapshot.schoolName,
    sha256: checksum,
    counts: {
      classes: params.snapshot.classes.length,
      students: params.snapshot.students.length,
      feeStructures: params.snapshot.feeStructures.length,
      payments: params.snapshot.payments.length,
    },
    totals: {
      totalCollected,
    },
  };

  const zip = new JSZip();
  zip.file('database.json', databaseJson);
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));

  const zipBytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const encryptedBytes = await encryptBackupBytes(zipBytes, params.password);

  return {
    encryptedBytes,
    zipSizeBytes: zipBytes.byteLength,
    encryptedSizeBytes: encryptedBytes.byteLength,
    manifest,
  };
}

function assertRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`Backup integrity error: ${label} must be an object.`);
  }
  return value as Record<string, unknown>;
}

function validateSnapshotIntegrity(raw: unknown): { snapshot: DatabaseSnapshot; warnings: string[] } {
  const obj = assertRecord(raw, 'database snapshot');
  const warnings: string[] = [];

  if (typeof obj.schemaVersion !== 'number' || obj.schemaVersion < 1) {
    throw new Error('Backup integrity error: unsupported or missing schemaVersion.');
  }
  if (!Array.isArray(obj.classes)) throw new Error('Backup integrity error: classes array is missing.');
  if (!Array.isArray(obj.students)) throw new Error('Backup integrity error: students array is missing.');
  if (!Array.isArray(obj.feeStructures)) throw new Error('Backup integrity error: feeStructures array is missing.');
  if (!Array.isArray(obj.payments)) throw new Error('Backup integrity error: payments array is missing.');

  const classIds = new Set<string>();
  const classNames = new Set<string>();
  const classes: SchoolClass[] = obj.classes.map((item, idx) => {
    const c = assertRecord(item, `classes[${idx}]`);
    if (typeof c.id !== 'string' || !c.id.trim()) throw new Error(`Corrupted class ID at index ${idx}.`);
    if (typeof c.name !== 'string' || !c.name.trim()) throw new Error(`Corrupted class name at index ${idx}.`);
    const nameLower = c.name.trim().toLowerCase();
    if (classIds.has(c.id)) throw new Error(`Duplicate class ID detected: ${c.id}.`);
    if (classNames.has(nameLower)) throw new Error(`Duplicate class name detected: ${c.name}.`);
    classIds.add(c.id);
    classNames.add(nameLower);

    const sections = Array.isArray(c.sections)
      ? Array.from(new Set(c.sections.map((s) => String(s).trim()).filter(Boolean)))
      : [];

    return {
      id: c.id,
      name: c.name.trim(),
      nameLower,
      sections,
      createdAt: typeof c.createdAt === 'string' ? c.createdAt : new Date().toISOString(),
      updatedAt: typeof c.updatedAt === 'string' ? c.updatedAt : new Date().toISOString(),
    };
  });

  const studentIds = new Set<string>();
  const admissionNumbers = new Set<string>();
  const students: Student[] = obj.students.map((item, idx) => {
    const s = assertRecord(item, `students[${idx}]`);
    if (typeof s.id !== 'string' || !s.id.trim()) throw new Error(`Corrupted student ID at index ${idx}.`);
    if (typeof s.studentName !== 'string' || !s.studentName.trim()) {
      throw new Error(`Corrupted student name at index ${idx}.`);
    }
    if (typeof s.admissionNumber !== 'string' || !s.admissionNumber.trim()) {
      throw new Error(`Corrupted admission number at index ${idx}.`);
    }
    if (typeof s.classId !== 'string' || !s.classId.trim()) {
      throw new Error(`Corrupted class reference for student ${s.studentName}.`);
    }
    const admLower = s.admissionNumber.trim().toLowerCase();
    if (studentIds.has(s.id)) throw new Error(`Duplicate student ID detected: ${s.id}.`);
    if (admissionNumbers.has(admLower)) {
      throw new Error(`Duplicate admission number detected: ${s.admissionNumber}.`);
    }
    if (!classIds.has(s.classId)) {
      throw new Error(`Student "${s.studentName}" references missing class ID "${s.classId}".`);
    }
    studentIds.add(s.id);
    admissionNumbers.add(admLower);

    return {
      id: s.id,
      studentName: s.studentName.trim(),
      fatherName: typeof s.fatherName === 'string' ? s.fatherName.trim() : '',
      admissionNumber: s.admissionNumber.trim(),
      admissionNumberLower: admLower,
      mobileNumber: typeof s.mobileNumber === 'string' ? s.mobileNumber.trim() : '',
      classId: s.classId,
      section: typeof s.section === 'string' ? s.section.trim() : '',
      admissionDate: typeof s.admissionDate === 'string' ? s.admissionDate : '',
      address: typeof s.address === 'string' ? s.address.trim() : '',
      createdAt: typeof s.createdAt === 'string' ? s.createdAt : new Date().toISOString(),
      updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : new Date().toISOString(),
    };
  });

  const feeClassIds = new Set<string>();
  const feeStructures: FeeStructure[] = obj.feeStructures.map((item, idx) => {
    const f = assertRecord(item, `feeStructures[${idx}]`);
    if (typeof f.classId !== 'string' || !f.classId.trim()) {
      throw new Error(`Corrupted fee structure classId at index ${idx}.`);
    }
    const totalAnnualFee = Number(f.totalAnnualFee);
    if (!Number.isFinite(totalAnnualFee) || totalAnnualFee < 0) {
      throw new Error(`Invalid fee amount for class ${f.classId}.`);
    }
    if (feeClassIds.has(f.classId)) {
      throw new Error(`Duplicate fee structure for class ${f.classId}.`);
    }
    feeClassIds.add(f.classId);

    const breakdown = Array.isArray(f.breakdown)
      ? f.breakdown
          .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object'))
          .map((b) => ({
            label: String(b.label ?? '').trim() || 'Fee Component',
            amount: Math.max(0, Number(b.amount) || 0),
          }))
      : [];

    return {
      classId: f.classId,
      totalAnnualFee,
      breakdown,
      academicYear: typeof f.academicYear === 'string' ? f.academicYear : '2026-27',
      updatedAt: typeof f.updatedAt === 'string' ? f.updatedAt : new Date().toISOString(),
    };
  });

  const txnIds = new Set<string>();
  const idempotencyKeys = new Set<string>();
  const payments: PaymentRecord[] = obj.payments.map((item, idx) => {
    const p = assertRecord(item, `payments[${idx}]`);
    if (typeof p.transactionId !== 'string' || !p.transactionId.trim()) {
      throw new Error(`Corrupted payment transactionId at index ${idx}.`);
    }
    if (typeof p.studentId !== 'string' || !p.studentId.trim()) {
      throw new Error(`Corrupted payment studentId for transaction ${p.transactionId}.`);
    }
    const amountPaid = Number(p.amountPaid);
    if (!Number.isFinite(amountPaid) || amountPaid <= 0) {
      throw new Error(`Invalid payment amount in transaction ${p.transactionId}.`);
    }
    if (txnIds.has(p.transactionId)) {
      throw new Error(`Duplicate transactionId detected: ${p.transactionId}.`);
    }
    txnIds.add(p.transactionId);

    const idempotencyKey =
      typeof p.idempotencyKey === 'string' && p.idempotencyKey.trim()
        ? p.idempotencyKey.trim()
        : `legacy_${p.transactionId}`;
    if (idempotencyKeys.has(idempotencyKey)) {
      throw new Error(`Duplicate payment idempotency key detected: ${idempotencyKey}.`);
    }
    idempotencyKeys.add(idempotencyKey);

    if (!studentIds.has(p.studentId)) {
      warnings.push(`Payment ${p.transactionId} references historical student ID ${p.studentId}.`);
    }

    const validModes = ['Cash', 'Bank Transfer', 'UPI', 'Cheque', 'Card'] as const;
    const mode = validModes.includes(p.paymentMode as (typeof validModes)[number])
      ? (p.paymentMode as PaymentRecord['paymentMode'])
      : 'Cash';

    return {
      transactionId: p.transactionId.trim(),
      idempotencyKey,
      studentId: p.studentId.trim(),
      studentName: typeof p.studentName === 'string' ? p.studentName.trim() : 'Unknown Student',
      admissionNumber: typeof p.admissionNumber === 'string' ? p.admissionNumber.trim() : '',
      classId: typeof p.classId === 'string' ? p.classId.trim() : '',
      className: typeof p.className === 'string' ? p.className.trim() : '',
      section: typeof p.section === 'string' ? p.section.trim() : '',
      amountPaid,
      paymentDate: typeof p.paymentDate === 'string' ? p.paymentDate : '',
      previousBalance: Number.isFinite(Number(p.previousBalance)) ? Number(p.previousBalance) : 0,
      remainingBalance: Number.isFinite(Number(p.remainingBalance)) ? Number(p.remainingBalance) : 0,
      paymentMode: mode,
      remarks: typeof p.remarks === 'string' ? p.remarks.trim() : '',
      createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
    };
  });

  const rawSettings = obj.settings && typeof obj.settings === 'object' ? (obj.settings as Record<string, unknown>) : {};
  const settings = {
    schoolName: typeof rawSettings.schoolName === 'string' && rawSettings.schoolName.trim()
      ? rawSettings.schoolName.trim()
      : typeof obj.schoolName === 'string' && obj.schoolName.trim()
        ? obj.schoolName.trim()
        : 'Greenfield Academy',
    academicYear: typeof rawSettings.academicYear === 'string' ? rawSettings.academicYear : '2026-27',
    currencySymbol: typeof rawSettings.currencySymbol === 'string' ? rawSettings.currencySymbol : '₹',
    telegramChatId: typeof rawSettings.telegramChatId === 'string' ? rawSettings.telegramChatId : '8234089146',
    autoBackupEnabled: typeof rawSettings.autoBackupEnabled === 'boolean' ? rawSettings.autoBackupEnabled : true,
    updatedAt: typeof rawSettings.updatedAt === 'string' ? rawSettings.updatedAt : new Date().toISOString(),
  };

  return {
    snapshot: {
      schemaVersion: obj.schemaVersion,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
      schoolName: settings.schoolName,
      classes,
      students,
      feeStructures,
      payments,
      settings,
    },
    warnings,
  };
}

export async function inspectEncryptedBackup(
  encryptedBytes: Uint8Array,
  password: string,
  filename: string
): Promise<RestorePreview> {
  const zipBytes = await decryptBackupBytes(encryptedBytes, password);

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(zipBytes);
  } catch {
    throw new Error('Decrypted payload is not a valid ZIP archive. Backup file may be corrupted.');
  }

  const dbFile = zip.file('database.json');
  const manifestFile = zip.file('manifest.json');
  if (!dbFile || !manifestFile) {
    throw new Error('Backup ZIP is incomplete: missing database.json or manifest.json.');
  }

  const [databaseJson, manifestJson] = await Promise.all([
    dbFile.async('string'),
    manifestFile.async('string'),
  ]);

  let manifest: BackupManifest;
  let parsedSnapshot: unknown;
  try {
    manifest = JSON.parse(manifestJson) as BackupManifest;
    parsedSnapshot = JSON.parse(databaseJson);
  } catch {
    throw new Error('Backup JSON content is corrupted and cannot be parsed.');
  }

  if (manifest.format !== 'ScholarLedgerBackup') {
    throw new Error('Unrecognized backup manifest format.');
  }

  const computedHash = await sha256Hex(databaseJson);
  if (!manifest.sha256 || computedHash !== manifest.sha256) {
    throw new Error('Backup checksum verification failed. Database snapshot does not match manifest SHA-256.');
  }

  const { snapshot, warnings } = validateSnapshotIntegrity(parsedSnapshot);

  if (
    manifest.counts.classes !== snapshot.classes.length ||
    manifest.counts.students !== snapshot.students.length ||
    manifest.counts.feeStructures !== snapshot.feeStructures.length ||
    manifest.counts.payments !== snapshot.payments.length
  ) {
    throw new Error('Backup manifest record counts do not match the database snapshot.');
  }

  return {
    filename,
    manifest,
    snapshot,
    checksumVerified: true,
    warnings,
  };
}
