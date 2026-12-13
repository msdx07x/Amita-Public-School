import type {
  AppSettings,
  BackupLogEntry,
  BackupQueueItem,
  ClassFeeSummary,
  DatabaseSnapshot,
  FeeBreakdownItem,
  FeeStructure,
  PaymentRecord,
  SchoolClass,
  Student,
  StudentFeeSummary,
} from '../types/school';
import { formatLocalDate, generateId, generateTransactionId } from './compat';

export const DB_NAME = 'SchoolFeeManagerDB';
export const DB_VERSION = 1;
export const SCHEMA_VERSION = 1;

export const STORES = {
  CLASSES: 'classes',
  STUDENTS: 'students',
  FEE_STRUCTURES: 'feeStructures',
  PAYMENTS: 'payments',
  BACKUP_QUEUE: 'backupQueue',
  BACKUP_LOGS: 'backupLogs',
  SETTINGS: 'settings',
} as const;

export const DEFAULT_SETTINGS: AppSettings = {
  schoolName: 'ScholarLedger Public School',
  academicYear: '2026-27',
  currencySymbol: '₹',
  telegramChatId: '8234089146',
  backupPassword: '',
  autoBackupEnabled: true,
  updatedAt: new Date().toISOString(),
};

let dbPromise: Promise<IDBDatabase> | null = null;

export function resetDbConnectionForTests(): void {
  if (dbPromise) {
    dbPromise.then((db) => db.close()).catch(() => {});
  }
  dbPromise = null;
}

export function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not supported in this browser environment.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;

      if (!db.objectStoreNames.contains(STORES.CLASSES)) {
        const store = db.createObjectStore(STORES.CLASSES, { keyPath: 'id' });
        store.createIndex('nameLower', 'nameLower', { unique: true });
      }

      if (!db.objectStoreNames.contains(STORES.STUDENTS)) {
        const store = db.createObjectStore(STORES.STUDENTS, { keyPath: 'id' });
        store.createIndex('admissionNumberLower', 'admissionNumberLower', { unique: true });
        store.createIndex('classId', 'classId', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.FEE_STRUCTURES)) {
        db.createObjectStore(STORES.FEE_STRUCTURES, { keyPath: 'classId' });
      }

      if (!db.objectStoreNames.contains(STORES.PAYMENTS)) {
        const store = db.createObjectStore(STORES.PAYMENTS, { keyPath: 'transactionId' });
        store.createIndex('idempotencyKey', 'idempotencyKey', { unique: true });
        store.createIndex('studentId', 'studentId', { unique: false });
        store.createIndex('paymentDate', 'paymentDate', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.BACKUP_QUEUE)) {
        const store = db.createObjectStore(STORES.BACKUP_QUEUE, { keyPath: 'id' });
        store.createIndex('status', 'status', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.BACKUP_LOGS)) {
        const store = db.createObjectStore(STORES.BACKUP_LOGS, { keyPath: 'id' });
        store.createIndex('createdAt', 'timestamp', { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
        db.createObjectStore(STORES.SETTINGS, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(new Error(request.error?.message || 'Failed to open local IndexedDB database.'));
    };
  });

  return dbPromise;
}

function reqToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed.'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed.'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction was aborted.'));
  });
}

// ---------- Settings ----------

export async function getAppSettings(): Promise<AppSettings> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.SETTINGS, 'readonly');
  const record = await reqToPromise<{ key: string; value: AppSettings } | undefined>(
    tx.objectStore(STORES.SETTINGS).get('app')
  );
  await txDone(tx);
  if (!record?.value) {
    return { ...DEFAULT_SETTINGS };
  }
  return {
    ...DEFAULT_SETTINGS,
    ...record.value,
  };
}

export async function saveAppSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.SETTINGS, 'readwrite');
  const store = tx.objectStore(STORES.SETTINGS);
  const existing = await reqToPromise<{ key: string; value: AppSettings } | undefined>(store.get('app'));
  const updated: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...(existing?.value || {}),
    ...partial,
    updatedAt: new Date().toISOString(),
  };
  store.put({ key: 'app', value: updated });
  await txDone(tx);
  return updated;
}

// ---------- Classes CRUD ----------

export async function listClasses(): Promise<SchoolClass[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.CLASSES, 'readonly');
  const items = await reqToPromise<SchoolClass[]>(tx.objectStore(STORES.CLASSES).getAll());
  await txDone(tx);
  return items.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

export async function addClass(input: { name: string; sections: string[] }): Promise<SchoolClass> {
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    throw new Error('Class name is required.');
  }
  const normalizedSections = Array.from(
    new Set(input.sections.map((s) => s.trim().toUpperCase()).filter(Boolean))
  );

  const db = await openDatabase();
  const tx = db.transaction(STORES.CLASSES, 'readwrite');
  const store = tx.objectStore(STORES.CLASSES);
  const nameLower = trimmedName.toLowerCase();

  const existing = await reqToPromise<SchoolClass | undefined>(store.index('nameLower').get(nameLower));
  if (existing) {
    tx.abort();
    throw new Error(`Class "${trimmedName}" already exists.`);
  }

  const now = new Date().toISOString();
  const newClass: SchoolClass = {
    id: generateId('cls'),
    name: trimmedName,
    nameLower,
    sections: normalizedSections,
    createdAt: now,
    updatedAt: now,
  };

  store.add(newClass);
  await txDone(tx);
  return newClass;
}

export async function updateClass(
  id: string,
  input: { name: string; sections: string[] }
): Promise<SchoolClass> {
  const trimmedName = input.name.trim();
  if (!trimmedName) {
    throw new Error('Class name is required.');
  }
  const normalizedSections = Array.from(
    new Set(input.sections.map((s) => s.trim().toUpperCase()).filter(Boolean))
  );

  const db = await openDatabase();
  const tx = db.transaction(STORES.CLASSES, 'readwrite');
  const store = tx.objectStore(STORES.CLASSES);

  const current = await reqToPromise<SchoolClass | undefined>(store.get(id));
  if (!current) {
    tx.abort();
    throw new Error('Class not found.');
  }

  const nameLower = trimmedName.toLowerCase();
  const duplicate = await reqToPromise<SchoolClass | undefined>(store.index('nameLower').get(nameLower));
  if (duplicate && duplicate.id !== id) {
    tx.abort();
    throw new Error(`Another class named "${trimmedName}" already exists.`);
  }

  const updated: SchoolClass = {
    ...current,
    name: trimmedName,
    nameLower,
    sections: normalizedSections,
    updatedAt: new Date().toISOString(),
  };

  store.put(updated);
  await txDone(tx);
  return updated;
}

export async function deleteClassSafely(id: string): Promise<{ deletedClassName: string }> {
  const db = await openDatabase();
  const tx = db.transaction([STORES.CLASSES, STORES.STUDENTS, STORES.FEE_STRUCTURES], 'readwrite');
  const classStore = tx.objectStore(STORES.CLASSES);
  const studentStore = tx.objectStore(STORES.STUDENTS);
  const feeStore = tx.objectStore(STORES.FEE_STRUCTURES);

  const target = await reqToPromise<SchoolClass | undefined>(classStore.get(id));
  if (!target) {
    tx.abort();
    throw new Error('Class not found.');
  }

  const enrolledStudents = await reqToPromise<Student[]>(studentStore.index('classId').getAll(id));
  if (enrolledStudents.length > 0) {
    tx.abort();
    throw new Error(
      `Cannot delete "${target.name}" because ${enrolledStudents.length} student(s) are currently enrolled. Transfer those students to another class first.`
    );
  }

  classStore.delete(id);
  feeStore.delete(id);
  await txDone(tx);
  return { deletedClassName: target.name };
}

// ---------- Students CRUD & Transfer ----------

export async function listStudents(): Promise<Student[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.STUDENTS, 'readonly');
  const items = await reqToPromise<Student[]>(tx.objectStore(STORES.STUDENTS).getAll());
  await txDone(tx);
  return items.sort((a, b) => a.studentName.localeCompare(b.studentName));
}

export interface StudentInput {
  studentName: string;
  fatherName: string;
  admissionNumber: string;
  mobileNumber: string;
  classId: string;
  section: string;
  admissionDate: string;
  address?: string;
}

function validateStudentInput(input: StudentInput): StudentInput {
  const studentName = input.studentName.trim();
  const fatherName = input.fatherName.trim();
  const admissionNumber = input.admissionNumber.trim();
  const mobileNumber = input.mobileNumber.trim();
  const classId = input.classId.trim();
  const section = input.section.trim().toUpperCase();
  const admissionDate = input.admissionDate.trim() || formatLocalDate();
  const address = (input.address || '').trim();

  if (!studentName) throw new Error('Student name is required.');
  if (!fatherName) throw new Error("Father's name is required.");
  if (!admissionNumber) throw new Error('Admission number is required.');
  if (!mobileNumber) throw new Error('Mobile number is required.');
  if (!/^[+\d\s()-]{7,18}$/.test(mobileNumber)) {
    throw new Error('Please enter a valid mobile number (7–18 digits).');
  }
  if (!classId) throw new Error('Class selection is required.');

  return {
    studentName,
    fatherName,
    admissionNumber,
    mobileNumber,
    classId,
    section,
    admissionDate,
    address,
  };
}

export async function addStudent(rawInput: StudentInput): Promise<Student> {
  const input = validateStudentInput(rawInput);
  const db = await openDatabase();
  const tx = db.transaction([STORES.STUDENTS, STORES.CLASSES], 'readwrite');
  const studentStore = tx.objectStore(STORES.STUDENTS);
  const classStore = tx.objectStore(STORES.CLASSES);

  const cls = await reqToPromise<SchoolClass | undefined>(classStore.get(input.classId));
  if (!cls) {
    tx.abort();
    throw new Error('Selected class does not exist.');
  }

  const admLower = input.admissionNumber.toLowerCase();
  const dup = await reqToPromise<Student | undefined>(
    studentStore.index('admissionNumberLower').get(admLower)
  );
  if (dup) {
    tx.abort();
    throw new Error(`Admission number "${input.admissionNumber}" is already assigned to ${dup.studentName}.`);
  }

  const now = new Date().toISOString();
  const student: Student = {
    id: generateId('stu'),
    studentName: input.studentName,
    fatherName: input.fatherName,
    admissionNumber: input.admissionNumber,
    admissionNumberLower: admLower,
    mobileNumber: input.mobileNumber,
    classId: input.classId,
    section: input.section,
    admissionDate: input.admissionDate,
    address: input.address,
    createdAt: now,
    updatedAt: now,
  };

  studentStore.add(student);
  await txDone(tx);
  return student;
}

export async function updateStudent(id: string, rawInput: StudentInput): Promise<Student> {
  const input = validateStudentInput(rawInput);
  const db = await openDatabase();
  const tx = db.transaction([STORES.STUDENTS, STORES.CLASSES], 'readwrite');
  const studentStore = tx.objectStore(STORES.STUDENTS);
  const classStore = tx.objectStore(STORES.CLASSES);

  const current = await reqToPromise<Student | undefined>(studentStore.get(id));
  if (!current) {
    tx.abort();
    throw new Error('Student not found.');
  }

  const cls = await reqToPromise<SchoolClass | undefined>(classStore.get(input.classId));
  if (!cls) {
    tx.abort();
    throw new Error('Selected class does not exist.');
  }

  const admLower = input.admissionNumber.toLowerCase();
  const dup = await reqToPromise<Student | undefined>(
    studentStore.index('admissionNumberLower').get(admLower)
  );
  if (dup && dup.id !== id) {
    tx.abort();
    throw new Error(`Admission number "${input.admissionNumber}" is already assigned to ${dup.studentName}.`);
  }

  const updated: Student = {
    ...current,
    studentName: input.studentName,
    fatherName: input.fatherName,
    admissionNumber: input.admissionNumber,
    admissionNumberLower: admLower,
    mobileNumber: input.mobileNumber,
    classId: input.classId,
    section: input.section,
    admissionDate: input.admissionDate,
    address: input.address,
    updatedAt: new Date().toISOString(),
  };

  studentStore.put(updated);
  await txDone(tx);
  return updated;
}

export async function transferStudent(
  studentId: string,
  targetClassId: string,
  targetSection: string
): Promise<{ student: Student; fromClassName: string; toClassName: string }> {
  const db = await openDatabase();
  const tx = db.transaction([STORES.STUDENTS, STORES.CLASSES], 'readwrite');
  const studentStore = tx.objectStore(STORES.STUDENTS);
  const classStore = tx.objectStore(STORES.CLASSES);

  const student = await reqToPromise<Student | undefined>(studentStore.get(studentId));
  if (!student) {
    tx.abort();
    throw new Error('Student not found.');
  }

  const fromClass = await reqToPromise<SchoolClass | undefined>(classStore.get(student.classId));
  const toClass = await reqToPromise<SchoolClass | undefined>(classStore.get(targetClassId));
  if (!toClass) {
    tx.abort();
    throw new Error('Destination class does not exist.');
  }

  const cleanSection = targetSection.trim().toUpperCase();
  if (student.classId === targetClassId && student.section === cleanSection) {
    tx.abort();
    throw new Error('Student is already in the selected class and section.');
  }

  const updated: Student = {
    ...student,
    classId: targetClassId,
    section: cleanSection,
    updatedAt: new Date().toISOString(),
  };

  studentStore.put(updated);
  await txDone(tx);
  return {
    student: updated,
    fromClassName: fromClass?.name || 'Previous Class',
    toClassName: toClass.name,
  };
}

// ---------- Class-Wise Fee Structures ----------

export async function listFeeStructures(): Promise<FeeStructure[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.FEE_STRUCTURES, 'readonly');
  const items = await reqToPromise<FeeStructure[]>(tx.objectStore(STORES.FEE_STRUCTURES).getAll());
  await txDone(tx);
  return items;
}

export async function saveFeeStructure(input: {
  classId: string;
  totalAnnualFee: number;
  breakdown?: FeeBreakdownItem[];
  academicYear?: string;
}): Promise<{ feeStructure: FeeStructure; className: string }> {
  const amount = Number(input.totalAnnualFee);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error('Total annual fee must be a valid non-negative number.');
  }

  const db = await openDatabase();
  const tx = db.transaction([STORES.FEE_STRUCTURES, STORES.CLASSES, STORES.SETTINGS], 'readwrite');
  const feeStore = tx.objectStore(STORES.FEE_STRUCTURES);
  const classStore = tx.objectStore(STORES.CLASSES);
  const settingsStore = tx.objectStore(STORES.SETTINGS);

  const cls = await reqToPromise<SchoolClass | undefined>(classStore.get(input.classId));
  if (!cls) {
    tx.abort();
    throw new Error('Selected class does not exist.');
  }

  const settingsRecord = await reqToPromise<{ key: string; value: AppSettings } | undefined>(
    settingsStore.get('app')
  );
  const academicYear = input.academicYear || settingsRecord?.value?.academicYear || DEFAULT_SETTINGS.academicYear;

  const cleanBreakdown = (input.breakdown || [])
    .map((item) => ({
      label: item.label.trim(),
      amount: Math.max(0, Number(item.amount) || 0),
    }))
    .filter((item) => item.label.length > 0 && item.amount > 0);

  const feeStructure: FeeStructure = {
    classId: input.classId,
    totalAnnualFee: Math.round(amount * 100) / 100,
    breakdown: cleanBreakdown,
    academicYear,
    updatedAt: new Date().toISOString(),
  };

  // NOTE: Updating fee structure NEVER touches previous payment records in STORES.PAYMENTS.
  feeStore.put(feeStructure);
  await txDone(tx);
  return { feeStructure, className: cls.name };
}

// ---------- Immutable Fee Collection & Payment History ----------

export async function listPayments(): Promise<PaymentRecord[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.PAYMENTS, 'readonly');
  const items = await reqToPromise<PaymentRecord[]>(tx.objectStore(STORES.PAYMENTS).getAll());
  await txDone(tx);
  return items.sort((a, b) => {
    const dateCmp = b.paymentDate.localeCompare(a.paymentDate);
    if (dateCmp !== 0) return dateCmp;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export interface CollectFeeInput {
  studentId: string;
  amountPaid: number;
  paymentDate: string;
  paymentMode: PaymentRecord['paymentMode'];
  remarks?: string;
  idempotencyKey?: string;
  allowOverpayment?: boolean;
}

export async function collectFeePayment(input: CollectFeeInput): Promise<PaymentRecord> {
  const amount = Math.round(Number(input.amountPaid) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  const paymentDate = input.paymentDate.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
    throw new Error('Please select a valid payment date.');
  }

  const idempotencyKey = (input.idempotencyKey || generateId('idem')).trim();

  const db = await openDatabase();
  const tx = db.transaction(
    [STORES.STUDENTS, STORES.CLASSES, STORES.FEE_STRUCTURES, STORES.PAYMENTS],
    'readwrite'
  );
  const studentStore = tx.objectStore(STORES.STUDENTS);
  const classStore = tx.objectStore(STORES.CLASSES);
  const feeStore = tx.objectStore(STORES.FEE_STRUCTURES);
  const paymentStore = tx.objectStore(STORES.PAYMENTS);

  // Guard 1: Idempotency key duplicate protection
  const existingByKey = await reqToPromise<PaymentRecord | undefined>(
    paymentStore.index('idempotencyKey').get(idempotencyKey)
  );
  if (existingByKey) {
    tx.abort();
    throw new Error(
      `Duplicate payment blocked. Transaction ${existingByKey.transactionId} was already recorded.`
    );
  }

  const student = await reqToPromise<Student | undefined>(studentStore.get(input.studentId));
  if (!student) {
    tx.abort();
    throw new Error('Selected student was not found.');
  }

  const schoolClass = await reqToPromise<SchoolClass | undefined>(classStore.get(student.classId));
  const feeStructure = await reqToPromise<FeeStructure | undefined>(feeStore.get(student.classId));
  if (!feeStructure || feeStructure.totalAnnualFee <= 0) {
    tx.abort();
    throw new Error(
      `No annual fee structure has been configured for ${schoolClass?.name || 'this class'}. Set the fee structure first.`
    );
  }

  const existingPayments = await reqToPromise<PaymentRecord[]>(
    paymentStore.index('studentId').getAll(student.id)
  );

  // Guard 2: Rapid accidental double-submission protection (same student, exact same amount & date within 15 seconds)
  const nowMs = Date.now();
  const duplicateRecent = existingPayments.find((p) => {
    const pMs = Date.parse(p.createdAt);
    return (
      p.amountPaid === amount &&
      p.paymentDate === paymentDate &&
      Number.isFinite(pMs) &&
      Math.abs(nowMs - pMs) < 15_000
    );
  });
  if (duplicateRecent) {
    tx.abort();
    throw new Error(
      `An identical payment of ${amount} for ${student.studentName} on ${paymentDate} was just saved (${duplicateRecent.transactionId}). Wait 15 seconds if this is intentionally a second installment.`
    );
  }

  const totalPaidBefore =
    Math.round(existingPayments.reduce((sum, p) => sum + p.amountPaid, 0) * 100) / 100;
  const previousBalance =
    Math.round(Math.max(0, feeStructure.totalAnnualFee - totalPaidBefore) * 100) / 100;

  if (!input.allowOverpayment && previousBalance <= 0) {
    tx.abort();
    throw new Error(`${student.studentName} has already paid the full annual fee (Remaining balance is 0).`);
  }

  if (!input.allowOverpayment && amount > previousBalance) {
    tx.abort();
    throw new Error(
      `Payment amount (${amount}) exceeds remaining balance (${previousBalance}). Enter an amount up to ${previousBalance}.`
    );
  }

  const remainingBalance = Math.round(Math.max(0, previousBalance - amount) * 100) / 100;

  let transactionId = generateTransactionId(paymentDate);
  // Ensure unique transaction ID
  const collision = await reqToPromise<PaymentRecord | undefined>(paymentStore.get(transactionId));
  if (collision) {
    transactionId = generateTransactionId(paymentDate);
  }

  const record: PaymentRecord = {
    transactionId,
    idempotencyKey,
    studentId: student.id,
    studentName: student.studentName,
    admissionNumber: student.admissionNumber,
    classId: student.classId,
    className: schoolClass?.name || 'Unknown Class',
    section: student.section,
    amountPaid: amount,
    paymentDate,
    previousBalance,
    remainingBalance,
    paymentMode: input.paymentMode || 'Cash',
    remarks: (input.remarks || '').trim(),
    createdAt: new Date(nowMs).toISOString(),
  };

  // Append-only: .add() ensures we can NEVER overwrite an existing payment record.
  paymentStore.add(record);
  await txDone(tx);
  return record;
}

// ---------- Consistent Snapshot & Atomic Restore ----------

export async function exportConsistentSnapshot(): Promise<DatabaseSnapshot> {
  const db = await openDatabase();
  // Single read-only transaction across all domain stores guarantees snapshot consistency!
  const tx = db.transaction(
    [STORES.CLASSES, STORES.STUDENTS, STORES.FEE_STRUCTURES, STORES.PAYMENTS, STORES.SETTINGS],
    'readonly'
  );

  const [classes, students, feeStructures, payments, settingsEntry] = await Promise.all([
    reqToPromise<SchoolClass[]>(tx.objectStore(STORES.CLASSES).getAll()),
    reqToPromise<Student[]>(tx.objectStore(STORES.STUDENTS).getAll()),
    reqToPromise<FeeStructure[]>(tx.objectStore(STORES.FEE_STRUCTURES).getAll()),
    reqToPromise<PaymentRecord[]>(tx.objectStore(STORES.PAYMENTS).getAll()),
    reqToPromise<{ key: string; value: AppSettings } | undefined>(
      tx.objectStore(STORES.SETTINGS).get('app')
    ),
  ]);

  await txDone(tx);

  const mergedSettings: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...(settingsEntry?.value || {}),
  };

  // Exclude sensitive local passwords/hashes from the exported JSON inside the backup for defense-in-depth
  const {
    backupPassword: _omitBackup,
    feeCollectionPasswordHash: _omitHash,
    feeCollectionPasswordSalt: _omitSalt,
    ...safeSettings
  } = mergedSettings;

  return {
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    schoolName: safeSettings.schoolName,
    classes,
    students,
    feeStructures,
    payments,
    settings: safeSettings,
  };
}

export async function restoreSnapshotAtomically(snapshot: DatabaseSnapshot): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(
    [STORES.CLASSES, STORES.STUDENTS, STORES.FEE_STRUCTURES, STORES.PAYMENTS, STORES.SETTINGS],
    'readwrite'
  );

  const classStore = tx.objectStore(STORES.CLASSES);
  const studentStore = tx.objectStore(STORES.STUDENTS);
  const feeStore = tx.objectStore(STORES.FEE_STRUCTURES);
  const paymentStore = tx.objectStore(STORES.PAYMENTS);
  const settingsStore = tx.objectStore(STORES.SETTINGS);

  // Preserve current local passwords so restoring doesn't break automatic backups or fee security
  const existingSettingsRecord = await reqToPromise<{ key: string; value: AppSettings } | undefined>(
    settingsStore.get('app')
  );
  const currentPassword = existingSettingsRecord?.value?.backupPassword || '';
  const currentFeeHash = existingSettingsRecord?.value?.feeCollectionPasswordHash;
  const currentFeeSalt = existingSettingsRecord?.value?.feeCollectionPasswordSalt;

  classStore.clear();
  studentStore.clear();
  feeStore.clear();
  paymentStore.clear();

  for (const cls of snapshot.classes) {
    classStore.add(cls);
  }
  for (const stu of snapshot.students) {
    studentStore.add(stu);
  }
  for (const fee of snapshot.feeStructures) {
    feeStore.add(fee);
  }
  for (const pay of snapshot.payments) {
    paymentStore.add(pay);
  }

  const restoredSettings: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...snapshot.settings,
    backupPassword: currentPassword,
    feeCollectionPasswordHash: currentFeeHash,
    feeCollectionPasswordSalt: currentFeeSalt,
    defaultClassesSeeded: true,
    updatedAt: new Date().toISOString(),
  };
  settingsStore.put({ key: 'app', value: restoredSettings });

  // If ANY .add() throws (e.g. duplicate key or constraint violation), IndexedDB automatically
  // aborts the entire transaction and rolls back every store — zero partial restore!
  await txDone(tx);
}

// ---------- Backup Queue & Logs Persistence ----------

export async function saveBackupQueueItem(item: BackupQueueItem): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.BACKUP_QUEUE, 'readwrite');
  tx.objectStore(STORES.BACKUP_QUEUE).put(item);
  await txDone(tx);
}

export async function getBackupQueueItem(id: string): Promise<BackupQueueItem | undefined> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.BACKUP_QUEUE, 'readonly');
  const item = await reqToPromise<BackupQueueItem | undefined>(tx.objectStore(STORES.BACKUP_QUEUE).get(id));
  await txDone(tx);
  return item;
}

export async function listBackupQueue(): Promise<BackupQueueItem[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.BACKUP_QUEUE, 'readonly');
  const items = await reqToPromise<BackupQueueItem[]>(tx.objectStore(STORES.BACKUP_QUEUE).getAll());
  await txDone(tx);
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function pruneOldUploadedBackups(keepLatest = 30): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.BACKUP_QUEUE, 'readwrite');
  const store = tx.objectStore(STORES.BACKUP_QUEUE);
  const all = await reqToPromise<BackupQueueItem[]>(store.getAll());
  // NEVER prune pending, uploading, or failed backups — only prune older already-uploaded ones
  const uploaded = all
    .filter((b) => b.status === 'uploaded')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  if (uploaded.length > keepLatest) {
    for (const stale of uploaded.slice(keepLatest)) {
      store.delete(stale.id);
    }
  }
  await txDone(tx);
}

export async function appendBackupLog(entry: Omit<BackupLogEntry, 'id'>): Promise<BackupLogEntry> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.BACKUP_LOGS, 'readwrite');
  const log: BackupLogEntry = {
    ...entry,
    id: generateId('log'),
  };
  tx.objectStore(STORES.BACKUP_LOGS).add(log);
  await txDone(tx);
  return log;
}

export async function listBackupLogs(limit = 150): Promise<BackupLogEntry[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORES.BACKUP_LOGS, 'readonly');
  const items = await reqToPromise<BackupLogEntry[]>(tx.objectStore(STORES.BACKUP_LOGS).getAll());
  await txDone(tx);
  return items.sort((a, b) => b.timestamp.localeCompare(a.timestamp)).slice(0, limit);
}

// ---------- Derived Financial Summaries ----------

export function computeStudentFeeSummaries(
  classes: SchoolClass[],
  students: Student[],
  feeStructures: FeeStructure[],
  payments: PaymentRecord[]
): StudentFeeSummary[] {
  const classMap = new Map(classes.map((c) => [c.id, c]));
  const feeMap = new Map(feeStructures.map((f) => [f.classId, f]));
  const paymentsByStudent = new Map<string, PaymentRecord[]>();

  for (const p of payments) {
    const list = paymentsByStudent.get(p.studentId);
    if (list) list.push(p);
    else paymentsByStudent.set(p.studentId, [p]);
  }

  return students.map((student) => {
    const cls = classMap.get(student.classId);
    const fee = feeMap.get(student.classId);
    const stuPayments = paymentsByStudent.get(student.id) || [];

    const totalFee = fee ? fee.totalAnnualFee : 0;
    const paidFee =
      Math.round(stuPayments.reduce((sum, p) => sum + p.amountPaid, 0) * 100) / 100;
    const remainingFee = Math.round(Math.max(0, totalFee - paidFee) * 100) / 100;

    let lastPaymentDate: string | undefined;
    for (const p of stuPayments) {
      if (!lastPaymentDate || p.paymentDate > lastPaymentDate) {
        lastPaymentDate = p.paymentDate;
      }
    }

    let status: StudentFeeSummary['status'];
    if (!fee || totalFee <= 0) {
      status = 'No Fee Set';
    } else if (remainingFee <= 0) {
      status = 'Paid';
    } else if (paidFee > 0) {
      status = 'Partial';
    } else {
      status = 'Unpaid';
    }

    return {
      student,
      className: cls?.name || 'Unassigned',
      totalFee,
      paidFee,
      remainingFee,
      paymentCount: stuPayments.length,
      lastPaymentDate,
      status,
    };
  });
}

export function computeClassFeeSummaries(
  classes: SchoolClass[],
  studentSummaries: StudentFeeSummary[],
  feeStructures: FeeStructure[]
): ClassFeeSummary[] {
  const feeMap = new Map(feeStructures.map((f) => [f.classId, f]));
  return classes.map((schoolClass) => {
    const members = studentSummaries.filter((s) => s.student.classId === schoolClass.id);
    const fee = feeMap.get(schoolClass.id);
    const totalFees = Math.round(members.reduce((sum, s) => sum + s.totalFee, 0) * 100) / 100;
    const totalCollected = Math.round(members.reduce((sum, s) => sum + s.paidFee, 0) * 100) / 100;
    const totalRemaining = Math.round(members.reduce((sum, s) => sum + s.remainingFee, 0) * 100) / 100;

    return {
      schoolClass,
      studentCount: members.length,
      annualFeePerStudent: fee ? fee.totalAnnualFee : 0,
      totalFees,
      totalCollected,
      totalRemaining,
    };
  });
}

export async function ensureDefaultClassesSeeded(): Promise<boolean> {
  const db = await openDatabase();
  const tx = db.transaction([STORES.CLASSES, STORES.SETTINGS], 'readwrite');
  const classStore = tx.objectStore(STORES.CLASSES);
  const settingsStore = tx.objectStore(STORES.SETTINGS);

  const [existingClasses, settingsRecord] = await Promise.all([
    reqToPromise<SchoolClass[]>(classStore.getAll()),
    reqToPromise<{ key: string; value: AppSettings } | undefined>(settingsStore.get('app')),
  ]);

  const currentSettings: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...(settingsRecord?.value || {}),
  };

  if (currentSettings.defaultClassesSeeded || existingClasses.length > 0) {
    if (!currentSettings.defaultClassesSeeded) {
      settingsStore.put({
        key: 'app',
        value: { ...currentSettings, defaultClassesSeeded: true },
      });
    }
    await txDone(tx);
    return false;
  }

  const now = new Date().toISOString();
  for (let grade = 1; grade <= 12; grade++) {
    const name = `Class ${grade}`;
    const cls: SchoolClass = {
      id: generateId('cls'),
      name,
      nameLower: name.toLowerCase(),
      sections: ['A', 'B'],
      createdAt: now,
      updatedAt: now,
    };
    classStore.add(cls);
  }

  settingsStore.put({
    key: 'app',
    value: {
      ...currentSettings,
      defaultClassesSeeded: true,
      updatedAt: now,
    },
  });

  await txDone(tx);
  return true;
}

export async function loadAllSchoolData(): Promise<{
  classes: SchoolClass[];
  students: Student[];
  feeStructures: FeeStructure[];
  payments: PaymentRecord[];
  settings: AppSettings;
  backupQueue: BackupQueueItem[];
  backupLogs: BackupLogEntry[];
}> {
  await ensureDefaultClassesSeeded();

  const [classes, students, feeStructures, payments, settings, backupQueue, backupLogs] =
    await Promise.all([
      listClasses(),
      listStudents(),
      listFeeStructures(),
      listPayments(),
      getAppSettings(),
      listBackupQueue(),
      listBackupLogs(),
    ]);

  return {
    classes,
    students,
    feeStructures,
    payments,
    settings,
    backupQueue,
    backupLogs,
  };
}
