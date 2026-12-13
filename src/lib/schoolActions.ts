/**
 * Central mutation facade ensuring EVERY successful data-changing operation
 * automatically triggers an encrypted database backup event.
 */

import type {
  AppSettings,
  FeeBreakdownItem,
  FeeStructure,
  PaymentRecord,
  SchoolClass,
  Student,
} from '../types/school';
import { backupManager } from './backupManager';
import { formatLocalDate } from './compat';
import { hashCollectionPassword, verifyCollectionPassword } from './crypto';
import {
  addClass,
  addStudent,
  collectFeePayment,
  deleteClassSafely,
  getAppSettings,
  listClasses,
  saveAppSettings,
  saveFeeStructure,
  transferStudent,
  updateClass,
  updateStudent,
  type CollectFeeInput,
  type StudentInput,
} from './db';

async function triggerAutoBackup(action: string): Promise<void> {
  // Enqueue onto serialized backup chain so rapid changes are never lost
  await backupManager.enqueueBackup({
    backupType: 'Automatic',
    triggerAction: action,
  });
}

export async function createClassAndBackup(input: {
  name: string;
  sections: string[];
}): Promise<SchoolClass> {
  const created = await addClass(input);
  await triggerAutoBackup(`Added class: ${created.name}`);
  return created;
}

export async function editClassAndBackup(
  id: string,
  input: { name: string; sections: string[] }
): Promise<SchoolClass> {
  const updated = await updateClass(id, input);
  await triggerAutoBackup(`Edited class: ${updated.name}`);
  return updated;
}

export async function deleteClassAndBackup(id: string): Promise<{ deletedClassName: string }> {
  const res = await deleteClassSafely(id);
  await triggerAutoBackup(`Deleted class: ${res.deletedClassName}`);
  return res;
}

export async function createStudentAndBackup(input: StudentInput): Promise<Student> {
  const student = await addStudent(input);
  await triggerAutoBackup(`Added student: ${student.studentName} (${student.admissionNumber})`);
  return student;
}

export async function editStudentAndBackup(id: string, input: StudentInput): Promise<Student> {
  const student = await updateStudent(id, input);
  await triggerAutoBackup(`Edited student: ${student.studentName} (${student.admissionNumber})`);
  return student;
}

export async function transferStudentAndBackup(
  studentId: string,
  targetClassId: string,
  targetSection: string
): Promise<{ student: Student; fromClassName: string; toClassName: string }> {
  const result = await transferStudent(studentId, targetClassId, targetSection);
  await triggerAutoBackup(
    `Transferred ${result.student.studentName} from ${result.fromClassName} to ${result.toClassName}${
      result.student.section ? ` (${result.student.section})` : ''
    }`
  );
  return result;
}

export async function saveFeeStructureAndBackup(input: {
  classId: string;
  totalAnnualFee: number;
  breakdown?: FeeBreakdownItem[];
  academicYear?: string;
}): Promise<{ feeStructure: FeeStructure; className: string }> {
  const result = await saveFeeStructure(input);
  await triggerAutoBackup(
    `Updated fee structure for ${result.className} (Annual: ${result.feeStructure.totalAnnualFee})`
  );
  return result;
}

export async function setFeeCollectionPasswordAction(params: {
  newPassword: string;
  currentPassword?: string;
}): Promise<AppSettings> {
  const currentSettings = await getAppSettings();
  const hasExisting = Boolean(
    currentSettings.feeCollectionPasswordHash && currentSettings.feeCollectionPasswordSalt
  );

  if (hasExisting) {
    const validCurrent = await verifyCollectionPassword(
      params.currentPassword || '',
      currentSettings.feeCollectionPasswordHash!,
      currentSettings.feeCollectionPasswordSalt!
    );
    if (!validCurrent) {
      throw new Error('Current fee collection password is incorrect.');
    }
  }

  const { hash, salt } = await hashCollectionPassword(params.newPassword);
  const updated = await saveAppSettings({
    feeCollectionPasswordHash: hash,
    feeCollectionPasswordSalt: salt,
  });
  await triggerAutoBackup('Updated fee collection security password');
  return updated;
}

export async function collectFeeWithPasswordAndBackup(
  input: CollectFeeInput,
  collectionPassword: string
): Promise<PaymentRecord> {
  const settings = await getAppSettings();
  if (!settings.feeCollectionPasswordHash || !settings.feeCollectionPasswordSalt) {
    throw new Error(
      'Fee collection password is not configured yet. Please set a Fee Collection Password in Settings first.'
    );
  }

  const isAuthorized = await verifyCollectionPassword(
    collectionPassword,
    settings.feeCollectionPasswordHash,
    settings.feeCollectionPasswordSalt
  );
  if (!isAuthorized) {
    throw new Error('Incorrect fee collection password. Payment was not recorded.');
  }

  const payment = await collectFeePayment(input);
  await triggerAutoBackup(
    `Collected fee ${payment.amountPaid} from ${payment.studentName} (${payment.transactionId})`
  );
  return payment;
}

export async function collectFeeAndBackup(input: CollectFeeInput): Promise<PaymentRecord> {
  const payment = await collectFeePayment(input);
  await triggerAutoBackup(
    `Collected fee ${payment.amountPaid} from ${payment.studentName} (${payment.transactionId})`
  );
  return payment;
}

export async function updateSettingsAndBackup(
  partial: Partial<AppSettings>,
  triggerBackup = true
): Promise<AppSettings> {
  const updated = await saveAppSettings(partial);
  if (triggerBackup) {
    await triggerAutoBackup('Updated school & backup settings');
  }
  return updated;
}

/**
 * Seeds realistic sample fee structures, students, and initial payments
 * reusing existing Class 1–12 if already present.
 */
export async function loadSampleSchoolData(): Promise<void> {
  const existing = await listClasses();
  const findOrCreateClass = async (name: string, sections: string[]) => {
    const found = existing.find((c) => c.nameLower === name.toLowerCase());
    if (found) return found;
    return addClass({ name, sections });
  };

  const cls1 = await findOrCreateClass('Class 1', ['A', 'B']);
  const cls5 = await findOrCreateClass('Class 5', ['A', 'B']);
  const cls8 = await findOrCreateClass('Class 8', ['A', 'B', 'C']);
  const cls10 = await findOrCreateClass('Class 10', ['A', 'B']);
  const cls12 = await findOrCreateClass('Class 12', ['A', 'B']);

  await saveFeeStructure({
    classId: cls1.id,
    totalAnnualFee: 18000,
    breakdown: [
      { label: 'Tuition Fee', amount: 14000 },
      { label: 'Activity & Library', amount: 2500 },
      { label: 'Examination Fee', amount: 1500 },
    ],
  });
  await saveFeeStructure({
    classId: cls5.id,
    totalAnnualFee: 24000,
    breakdown: [
      { label: 'Tuition Fee', amount: 19000 },
      { label: 'Computer & Lab', amount: 3000 },
      { label: 'Examination Fee', amount: 2000 },
    ],
  });
  await saveFeeStructure({
    classId: cls8.id,
    totalAnnualFee: 30000,
    breakdown: [
      { label: 'Tuition Fee', amount: 24000 },
      { label: 'Science & Computer Lab', amount: 3500 },
      { label: 'Examination Fee', amount: 2500 },
    ],
  });
  await saveFeeStructure({
    classId: cls10.id,
    totalAnnualFee: 36000,
    breakdown: [
      { label: 'Tuition Fee', amount: 28000 },
      { label: 'Board Exam & Practical', amount: 5000 },
      { label: 'Library & Lab', amount: 3000 },
    ],
  });
  await saveFeeStructure({
    classId: cls12.id,
    totalAnnualFee: 42000,
    breakdown: [
      { label: 'Tuition Fee', amount: 33000 },
      { label: 'Board Practical & Lab', amount: 6000 },
      { label: 'Library & Examination', amount: 3000 },
    ],
  });

  const today = formatLocalDate();
  const s1 = await addStudent({
    studentName: 'Aarav Sharma',
    fatherName: 'Rajesh Sharma',
    admissionNumber: 'ADM-2026-001',
    mobileNumber: '9876543210',
    classId: cls1.id,
    section: 'A',
    admissionDate: '2026-04-02',
    address: '14 Civil Lines, Sector 4',
  });
  const s2 = await addStudent({
    studentName: 'Ananya Verma',
    fatherName: 'Suresh Verma',
    admissionNumber: 'ADM-2026-002',
    mobileNumber: '9811223344',
    classId: cls5.id,
    section: 'B',
    admissionDate: '2026-04-03',
    address: '28 Shastri Nagar',
  });
  const s3 = await addStudent({
    studentName: 'Kabir Patel',
    fatherName: 'Mahesh Patel',
    admissionNumber: 'ADM-2026-003',
    mobileNumber: '9898765432',
    classId: cls8.id,
    section: 'A',
    admissionDate: '2026-04-05',
    address: '72 Gandhi Road',
  });
  const s4 = await addStudent({
    studentName: 'Meera Nair',
    fatherName: 'Prakash Nair',
    admissionNumber: 'ADM-2026-004',
    mobileNumber: '9765432109',
    classId: cls10.id,
    section: 'A',
    admissionDate: '2026-04-06',
    address: '5 Lakeview Colony',
  });
  const s5 = await addStudent({
    studentName: 'Rohan Gupta',
    fatherName: 'Vikram Gupta',
    admissionNumber: 'ADM-2026-005',
    mobileNumber: '9911002233',
    classId: cls12.id,
    section: 'A',
    admissionDate: '2026-04-08',
    address: '91 Station Road',
  });

  await collectFeePayment({
    studentId: s1.id,
    amountPaid: 18000,
    paymentDate: '2026-04-12',
    paymentMode: 'UPI',
    remarks: 'Full annual fee paid',
  });
  await collectFeePayment({
    studentId: s2.id,
    amountPaid: 12000,
    paymentDate: '2026-04-18',
    paymentMode: 'Cash',
    remarks: 'Term 1 installment',
  });
  await collectFeePayment({
    studentId: s3.id,
    amountPaid: 15000,
    paymentDate: '2026-05-04',
    paymentMode: 'Bank Transfer',
    remarks: 'First half installment',
  });
  await collectFeePayment({
    studentId: s4.id,
    amountPaid: 20000,
    paymentDate: today,
    paymentMode: 'Cash',
    remarks: 'Term 1 & 2 installment',
  });
  await collectFeePayment({
    studentId: s5.id,
    amountPaid: 22000,
    paymentDate: today,
    paymentMode: 'UPI',
    remarks: 'First installment',
  });

  await triggerAutoBackup('Loaded sample school dataset (5 students, 5 fee structures, 5 payments)');
}
