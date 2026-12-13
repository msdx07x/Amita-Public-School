import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import { createApp } from '../server.ts';
import { createEncryptedZipBackup, inspectEncryptedBackup } from '../src/lib/archive.ts';
import { backupManager } from '../src/lib/backupManager.ts';
import {
  decryptBackupBytes,
  encryptBackupBytes,
  hasValidEncryptedHeader,
} from '../src/lib/crypto.ts';
import {
  addClass,
  addStudent,
  collectFeePayment,
  computeStudentFeeSummaries,
  deleteClassSafely,
  ensureDefaultClassesSeeded,
  exportConsistentSnapshot,
  getAppSettings,
  listBackupLogs,
  listBackupQueue,
  listClasses,
  listFeeStructures,
  listPayments,
  listStudents,
  resetDbConnectionForTests,
  saveAppSettings,
  saveFeeStructure,
  transferStudent,
  updateClass,
  updateStudent,
} from '../src/lib/db.ts';
import { buildStudentFeeStatementPdf } from '../src/lib/pdfStatement.ts';
import {
  collectFeeAndBackup,
  collectFeeWithPasswordAndBackup,
  createClassAndBackup,
  createStudentAndBackup,
  deleteClassAndBackup,
  editClassAndBackup,
  editStudentAndBackup,
  saveFeeStructureAndBackup,
  setFeeCollectionPasswordAction,
  transferStudentAndBackup,
} from '../src/lib/schoolActions.ts';

test('1. AES-256-GCM encryption, decryption, cross-engine interoperability & tamper rejection', async () => {
  const sample = new TextEncoder().encode('ScholarLedger confidential database ZIP bytes');
  const password = 'StrongSchoolPassword#2026';

  // Encrypt with Web Crypto, decrypt with @noble/ciphers pure-JS fallback (Windows 7 HTTP compatibility)
  const webEncrypted = await encryptBackupBytes(sample, password, {
    iterations: 20_000,
    engine: 'webcrypto',
  });
  assert.equal(hasValidEncryptedHeader(webEncrypted), true);

  const nobleDecrypted = await decryptBackupBytes(webEncrypted, password, { engine: 'noble' });
  assert.deepEqual(nobleDecrypted, sample);

  // Encrypt with @noble/ciphers, decrypt with Web Crypto
  const nobleEncrypted = await encryptBackupBytes(sample, password, {
    iterations: 20_000,
    engine: 'noble',
  });
  const webDecrypted = await decryptBackupBytes(nobleEncrypted, password, { engine: 'webcrypto' });
  assert.deepEqual(webDecrypted, sample);

  // Wrong password must fail
  await assert.rejects(() => decryptBackupBytes(webEncrypted, 'WrongPassword'), /Decryption failed/);

  // Tampered ciphertext byte must fail GCM authentication
  const tampered = new Uint8Array(webEncrypted);
  tampered[tampered.length - 5] ^= 0xff;
  await assert.rejects(() => decryptBackupBytes(tampered, password), /Decryption failed/);

  // Tampered header byte (AAD) must fail GCM authentication
  const tamperedHeader = new Uint8Array(webEncrypted);
  tamperedHeader[10] ^= 0x01;
  await assert.rejects(() => decryptBackupBytes(tamperedHeader, password), /Decryption failed/);
});

test('2. Full IndexedDB CRUD, unique constraints, immutable payments, fee recalculation & automatic backup queue', async () => {
  // Configure backup password so automatic backups trigger on every mutation
  await saveAppSettings({
    schoolName: 'Verification High School',
    backupPassword: 'TestBackupPass!99',
    telegramChatId: '8234089146',
    autoBackupEnabled: true,
  });

  // First verify immediate direct Telegram upload attempts when Telegram temporarily fails (never falsely marks uploaded)
  let shouldSucceed = false;
  let uploadCalls = 0;
  let lastUploadedSchoolName = '';
  let lastUploadedPassword = '';
  backupManager.setUploaderForTests(async (item, _chatId, backupPassword) => {
    uploadCalls += 1;
    lastUploadedSchoolName = item.schoolName || '';
    lastUploadedPassword = backupPassword || '';
    if (!shouldSucceed) {
      return { ok: false, error: 'Simulated temporary Telegram error' };
    }
    return { ok: true, messageId: 1000 + uploadCalls };
  });

  // Class CRUD
  const c1 = await createClassAndBackup({ name: 'Class 1', sections: ['A', 'B'] });
  const c2 = await createClassAndBackup({ name: 'Class 2', sections: ['A'] });
  await assert.rejects(() => addClass({ name: 'class 1', sections: [] }), /already exists/);

  const c1Edited = await editClassAndBackup(c1.id, { name: 'Class 1A', sections: ['A', 'B', 'C'] });
  assert.equal(c1Edited.name, 'Class 1A');

  // Fee structures
  await saveFeeStructureAndBackup({
    classId: c1.id,
    totalAnnualFee: 20000,
    breakdown: [{ label: 'Tuition', amount: 20000 }],
  });
  await saveFeeStructureAndBackup({
    classId: c2.id,
    totalAnnualFee: 25000,
    breakdown: [{ label: 'Tuition', amount: 25000 }],
  });

  // Student CRUD + duplicate admission number prevention
  const s1 = await createStudentAndBackup({
    studentName: 'Riya Sharma',
    fatherName: 'Anil Sharma',
    admissionNumber: 'ADM-1001',
    mobileNumber: '9876543210',
    classId: c1.id,
    section: 'A',
    admissionDate: '2026-04-01',
    address: '12 Main St',
  });

  await assert.rejects(
    () =>
      addStudent({
        studentName: 'Duplicate Student',
        fatherName: 'Someone',
        admissionNumber: 'adm-1001',
        mobileNumber: '9876543211',
        classId: c1.id,
        section: 'A',
        admissionDate: '2026-04-02',
      }),
    /already assigned/
  );

  await editStudentAndBackup(s1.id, {
    studentName: 'Riya Sharma',
    fatherName: 'Anil Kumar Sharma',
    admissionNumber: 'ADM-1001',
    mobileNumber: '9876543210',
    classId: c1.id,
    section: 'B',
    admissionDate: '2026-04-01',
    address: '12 Main St',
  });

  // Safe class deletion MUST block while student is enrolled
  await assert.rejects(() => deleteClassSafely(c1.id), /Cannot delete/);

  // Fee Collection + idempotency duplicate protection + overpayment guard
  const pay1 = await collectFeeAndBackup({
    studentId: s1.id,
    amountPaid: 8000,
    paymentDate: '2026-05-01',
    paymentMode: 'Cash',
    idempotencyKey: 'idem-test-001',
  });
  assert.equal(pay1.previousBalance, 20000);
  assert.equal(pay1.remainingBalance, 12000);

  // Duplicate idempotency key must be blocked
  await assert.rejects(
    () =>
      collectFeePayment({
        studentId: s1.id,
        amountPaid: 8000,
        paymentDate: '2026-05-01',
        paymentMode: 'Cash',
        idempotencyKey: 'idem-test-001',
      }),
    /Duplicate payment blocked/
  );

  // Overpayment must be blocked
  await assert.rejects(
    () =>
      collectFeePayment({
        studentId: s1.id,
        amountPaid: 15000,
        paymentDate: '2026-05-02',
        paymentMode: 'UPI',
      }),
    /exceeds remaining balance/
  );

  // Changing fee structure must NOT modify previous payment records
  await saveFeeStructureAndBackup({ classId: c1.id, totalAnnualFee: 22000 });
  const paymentsAfterFeeChange = await listPayments();
  assert.equal(paymentsAfterFeeChange.length, 1);
  assert.equal(paymentsAfterFeeChange[0].amountPaid, 8000);
  assert.equal(paymentsAfterFeeChange[0].previousBalance, 20000);
  assert.equal(paymentsAfterFeeChange[0].remainingBalance, 12000);

  // Summaries automatically reflect updated fee structure (22000 - 8000 = 14000 remaining)
  const summaries = computeStudentFeeSummaries(
    await listClasses(),
    await listStudents(),
    await listFeeStructures(),
    paymentsAfterFeeChange
  );
  assert.equal(summaries[0].totalFee, 22000);
  assert.equal(summaries[0].paidFee, 8000);
  assert.equal(summaries[0].remainingFee, 14000);

  // Transfer student to Class 2, then safely delete now-empty Class 1A
  await transferStudentAndBackup(s1.id, c2.id, 'A');
  const delRes = await deleteClassAndBackup(c1.id);
  assert.equal(delRes.deletedClassName, 'Class 1A');

  // Wait for immediate background backup chain to finish all triggered uploads
  await backupManager.waitForIdle();

  // Verify every single mutation triggered an immediate full backup & direct upload attempt,
  // and NONE were falsely marked uploaded while Telegram returned errors
  assert.ok(uploadCalls >= 9, `Expected >= 9 immediate Telegram upload attempts, got ${uploadCalls}`);
  const backupsAfterFailures = await listBackupQueue();
  assert.ok(backupsAfterFailures.length >= 9, `Expected >= 9 backups, got ${backupsAfterFailures.length}`);
  assert.equal(
    backupsAfterFailures.filter((b) => b.status === 'uploaded').length,
    0,
    'Failed uploads must never be marked uploaded'
  );

  // Now Telegram succeeds -> retry delivers all previously failed backups cleanly
  shouldSucceed = true;
  await backupManager.retryFailedUploads();

  const backupsAfterRetry = await listBackupQueue();
  assert.ok(backupsAfterRetry.every((b) => b.status === 'uploaded' && typeof b.telegramMessageId === 'number'));

  // And any subsequent single change IMMEDIATELY uploads straight to Telegram in background!
  const callsBeforeNextChange = uploadCalls;
  await editClassAndBackup(c2.id, { name: 'Class 2B', sections: ['A', 'B'] });
  await backupManager.waitForIdle();
  assert.equal(uploadCalls, callsBeforeNextChange + 1, 'Change must immediately trigger Telegram upload');
  const latestQueue = await listBackupQueue();
  assert.equal(latestQueue[0].status, 'uploaded');
  assert.equal(lastUploadedSchoolName, 'Verification High School');
  assert.equal(lastUploadedPassword, 'TestBackupPass!99');
  assert.ok(
    latestQueue[0].filename.startsWith('SchoolBackup_Verification_High_School_'),
    `Expected school name in backup filename, got ${latestQueue[0].filename}`
  );

  const logs = await listBackupLogs();
  assert.ok(logs.length > 0);
});

test('3. Encrypted ZIP snapshot validation, atomic restore & mandatory pre-restore safety backup', async () => {
  const password = 'TestBackupPass!99';
  const snapshotBefore = await exportConsistentSnapshot();
  const created = await createEncryptedZipBackup({
    snapshot: snapshotBefore,
    backupType: 'Manual',
    triggerAction: 'Snapshot before destructive mutation',
    backupDate: '2026-12-13',
    backupTime: '21:30:00',
    password,
  });

  // Add an extra class after snapshot so we can confirm restore rolls DB back cleanly
  const extraClass = await addClass({ name: 'Temporary Class 99', sections: ['Z'] });
  assert.ok((await listClasses()).some((c) => c.id === extraClass.id));

  // Inspect & validate backup
  const preview = await inspectEncryptedBackup(
    created.encryptedBytes,
    password,
    'SchoolBackup_2026-12-13_21-30-00.zip.enc'
  );
  assert.equal(preview.checksumVerified, true);
  assert.equal(preview.manifest.counts.students, snapshotBefore.students.length);

  // Perform safe restore -> must create Pre-Restore Safety Backup + atomically restore state
  const queueCountBefore = (await listBackupQueue()).length;
  const restoreRes = await backupManager.performSafeRestore(preview, password);
  assert.match(restoreRes.safetyBackupFilename, /^SchoolBackup_.*\.zip\.enc$/);

  const classesAfterRestore = await listClasses();
  assert.equal(
    classesAfterRestore.some((c) => c.id === extraClass.id),
    false,
    'Extra class created after backup must be removed after atomic restore'
  );
  assert.equal(classesAfterRestore.length, snapshotBefore.classes.length);

  const queueAfterRestore = await listBackupQueue();
  assert.ok(queueAfterRestore.length >= queueCountBefore);
  assert.ok(
    queueAfterRestore.some((b) => b.backupType === 'Pre-Restore Safety'),
    'Pre-Restore Safety Backup must exist'
  );

  await backupManager.waitForIdle();
  backupManager.setUploaderForTests(null);
});

test('4. Express Backend Telegram Proxy security, authorization, validation & delivery verification', async () => {
  const prevToken = process.env.TELEGRAM_BOT_TOKEN;
  const prevFetch = globalThis.fetch;

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    // 1. Status endpoint never exposes bot token
    delete process.env.TELEGRAM_BOT_TOKEN;
    const statusRes = await prevFetch(`${baseUrl}/api/telegram/status`);
    const statusJson = (await statusRes.json()) as { configured: boolean; defaultChatId: string };
    assert.equal(statusRes.status, 200);
    assert.equal(statusJson.configured, false);
    assert.equal(statusJson.defaultChatId, '8234089146');

    // 2. Unauthorized backup upload is rejected (401)
    const unauthRes = await prevFetch(`${baseUrl}/api/telegram/backup`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'ScholarLedger' },
    });
    assert.equal(unauthRes.status, 401);

    // 3. Token endpoint rejects requests without custom header (403)
    const badTokenReq = await prevFetch(`${baseUrl}/api/backup/token`, { method: 'POST' });
    assert.equal(badTokenReq.status, 403);

    // 4. Token endpoint issues valid Bearer token with proper header
    const tokRes = await prevFetch(`${baseUrl}/api/backup/token`, {
      method: 'POST',
      headers: { 'X-Requested-With': 'ScholarLedger' },
    });
    assert.equal(tokRes.status, 200);
    const { token } = (await tokRes.json()) as { token: string };
    assert.ok(token.includes('.'));

    // 5. Missing TELEGRAM_BOT_TOKEN returns 503 honestly
    const validEncrypted = await encryptBackupBytes(
      new TextEncoder().encode('dummy zip bytes'),
      'secret123',
      { iterations: 20_000 }
    );
    const formNoToken = new FormData();
    formNoToken.append(
      'backup',
      new Blob([validEncrypted.slice()]),
      'SchoolBackup_2026-12-13_21-30-00.zip.enc'
    );
    formNoToken.append('filename', 'SchoolBackup_2026-12-13_21-30-00.zip.enc');
    formNoToken.append('backupDate', '2026-12-13');
    formNoToken.append('backupTime', '21:30:00');
    formNoToken.append('backupType', 'Automatic');
    formNoToken.append('chatId', '8234089146');

    const res503 = await prevFetch(`${baseUrl}/api/telegram/backup`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'X-Requested-With': 'ScholarLedger' },
      body: formNoToken,
    });
    assert.equal(res503.status, 503);

    // 6. With TELEGRAM_BOT_TOKEN set: rejects non-SFMB garbage uploads (400)
    process.env.TELEGRAM_BOT_TOKEN = '123456:TEST_SECRET_TOKEN_NEVER_LEAK';
    const formBadMagic = new FormData();
    formBadMagic.append('backup', new Blob([new Uint8Array(100)]), 'SchoolBackup_2026-12-13_21-30-00.zip.enc');
    formBadMagic.append('filename', 'SchoolBackup_2026-12-13_21-30-00.zip.enc');
    const resBadMagic = await prevFetch(`${baseUrl}/api/telegram/backup`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'X-Requested-With': 'ScholarLedger' },
      body: formBadMagic,
    });
    assert.equal(resBadMagic.status, 400);

    // 7. Mock Telegram sendDocument response and verify exact caption & token protection
    let capturedCaption = '';
    let capturedChatId = '';
    let capturedUrl = '';
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const urlStr = typeof input === 'string' ? input : input.toString();
      if (urlStr.startsWith('https://api.telegram.org/')) {
        capturedUrl = urlStr;
        const body = init?.body as FormData;
        capturedCaption = String(body.get('caption') || '');
        capturedChatId = String(body.get('chat_id') || '');
        return new Response(
          JSON.stringify({ ok: true, result: { message_id: 77889, date: 1797197400 } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return prevFetch(input, init);
    }) as typeof fetch;

    const formValid = new FormData();
    formValid.append(
      'backup',
      new Blob([validEncrypted.slice()]),
      'SchoolBackup_St_Xavier_School_2026-12-13_21-30-00.zip.enc'
    );
    formValid.append('filename', 'SchoolBackup_St_Xavier_School_2026-12-13_21-30-00.zip.enc');
    formValid.append('schoolName', 'St. Xavier Public School');
    formValid.append('backupPassword', 'MySchoolPass#2026');
    formValid.append('backupDate', '2026-12-13');
    formValid.append('backupTime', '21:30:00');
    formValid.append('backupType', 'Automatic');
    formValid.append('chatId', '8234089146');

    const resOk = await prevFetch(`${baseUrl}/api/telegram/backup`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'X-Requested-With': 'ScholarLedger' },
      body: formValid,
    });
    const okJson = (await resOk.json()) as { ok: boolean; messageId: number };
    assert.equal(resOk.status, 200);
    assert.equal(okJson.ok, true);
    assert.equal(okJson.messageId, 77889);
    assert.equal(capturedChatId, '8234089146');
    assert.ok(capturedUrl.endsWith('/sendDocument'));
    assert.ok(capturedCaption.includes('School Fee Management Backup'));
    assert.ok(capturedCaption.includes('School Name: St. Xavier Public School'));
    assert.ok(capturedCaption.includes('Backup Password: MySchoolPass#2026'));
    assert.ok(capturedCaption.includes('Backup Date: 2026-12-13'));
    assert.ok(capturedCaption.includes('Backup Time: 21:30:00'));
    assert.ok(capturedCaption.includes('Backup Type: Automatic'));
    assert.ok(capturedCaption.includes('Database Status: Successful'));
  } finally {
    globalThis.fetch = prevFetch;
    if (prevToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = prevToken;
    server.close();
  }
});

test('5. Class 1-12 default seeding, Fee Collection Password enforcement & Student Fee PDF export', async () => {
  // Fresh DB to verify automatic Class 1..12 seeding on initial run
  resetDbConnectionForTests();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase('SchoolFeeManagerDB');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });

  const seededNow = await ensureDefaultClassesSeeded();
  assert.equal(seededNow, true);

  const classes = await listClasses();
  assert.equal(classes.length, 12);
  assert.equal(classes[0].name, 'Class 1');
  assert.equal(classes[11].name, 'Class 12');

  // Re-running must not duplicate or re-seed after a class is deleted
  await deleteClassSafely(classes[11].id);
  const seededAgain = await ensureDefaultClassesSeeded();
  assert.equal(seededAgain, false);
  assert.equal((await listClasses()).length, 11);

  // Set fee structure & enroll student in Class 1
  await saveFeeStructure({ classId: classes[0].id, totalAnnualFee: 24000 });
  const student = await addStudent({
    studentName: 'Aarav Verma',
    fatherName: 'Sunil Verma',
    admissionNumber: 'ADM-2026-501',
    mobileNumber: '9876500111',
    classId: classes[0].id,
    section: 'A',
    admissionDate: '2026-04-01',
    address: '10 Park Lane',
  });

  // Fee collection MUST fail before a Fee Collection Password is set in Settings
  await assert.rejects(
    () =>
      collectFeeWithPasswordAndBackup(
        {
          studentId: student.id,
          amountPaid: 6000,
          paymentDate: '2026-05-10',
          paymentMode: 'Cash',
        },
        'anypass'
      ),
    /Fee collection password is not configured/
  );

  // Configure Fee Collection Password in Settings (salted PBKDF2-SHA256 hash stored, never plaintext)
  await setFeeCollectionPasswordAction({ newPassword: 'CashDesk#2026' });
  const savedSettings = await getAppSettings();
  assert.ok(savedSettings.feeCollectionPasswordHash);
  assert.ok(savedSettings.feeCollectionPasswordSalt);
  assert.notEqual(savedSettings.feeCollectionPasswordHash, 'CashDesk#2026');

  // Changing password with wrong current password must fail
  await assert.rejects(
    () =>
      setFeeCollectionPasswordAction({
        currentPassword: 'WrongCurrentPassword',
        newPassword: 'NewPassword#2026',
      }),
    /Current fee collection password is incorrect/
  );

  // Fee collection with wrong password must fail and record ZERO payments
  await assert.rejects(
    () =>
      collectFeeWithPasswordAndBackup(
        {
          studentId: student.id,
          amountPaid: 6000,
          paymentDate: '2026-05-10',
          paymentMode: 'Cash',
        },
        'WrongPass'
      ),
    /Incorrect fee collection password/
  );
  assert.equal((await listPayments()).length, 0);

  // Fee collection with correct password succeeds!
  const p1 = await collectFeeWithPasswordAndBackup(
    {
      studentId: student.id,
      amountPaid: 10000,
      paymentDate: '2026-05-10',
      paymentMode: 'UPI',
      remarks: 'First installment',
    },
    'CashDesk#2026'
  );
  assert.equal(p1.amountPaid, 10000);
  assert.equal(p1.remainingBalance, 14000);

  // Generate real offline Student Fee Statement PDF
  const allClasses = await listClasses();
  const allStudents = await listStudents();
  const allFees = await listFeeStructures();
  const allPayments = await listPayments();
  const summaries = computeStudentFeeSummaries(allClasses, allStudents, allFees, allPayments);

  const { doc, filename } = buildStudentFeeStatementPdf({
    summary: summaries[0],
    payments: allPayments,
    settings: savedSettings,
  });

  assert.equal(filename, 'FeeStatement_Aarav_Verma_ADM-2026-501.pdf');
  const pdfOutput = doc.output('arraybuffer');
  const headerText = new TextDecoder().decode(new Uint8Array(pdfOutput).slice(0, 5));
  assert.equal(headerText, '%PDF-');
  assert.ok(pdfOutput.byteLength > 1500, 'Generated PDF should contain structured statement content');
  await backupManager.waitForIdle();
});

