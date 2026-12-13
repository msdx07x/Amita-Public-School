import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { AppSettings, PaymentRecord, StudentFeeSummary } from '../types/school';
import { formatDisplayDate, formatLocalDate } from './compat';

function pdfCurrency(amount: number, symbol: string): string {
  // Standard PDF Type1 fonts (Helvetica) do not support the Unicode ₹ symbol; map to Rs. cleanly
  const safeSymbol = symbol.trim() === '₹' ? 'Rs. ' : symbol;
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    const formatted = new Intl.NumberFormat('en-IN', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(safe);
    return `${safeSymbol}${formatted}`;
  } catch {
    return `${safeSymbol}${safe.toFixed(2)}`;
  }
}

function safeFilenamePart(value: string): string {
  return value
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'Student';
}

export function buildStudentFeeStatementPdf(params: {
  summary: StudentFeeSummary;
  payments: PaymentRecord[];
  settings: AppSettings;
}): { doc: jsPDF; filename: string } {
  const { summary, settings } = params;
  const student = summary.student;
  const currency = settings.currencySymbol || '₹';

  // Chronological order (oldest first) for clear running ledger history
  const studentPayments = [...params.payments]
    .filter((p) => p.studentId === student.id)
    .sort((a, b) => {
      const cmp = a.paymentDate.localeCompare(b.paymentDate);
      if (cmp !== 0) return cmp;
      return a.createdAt.localeCompare(b.createdAt);
    });

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;

  // Executive Midnight Navy Header Banner
  doc.setFillColor(15, 23, 42); // #0F172A
  doc.rect(0, 0, pageWidth, 34, 'F');

  // Subtle Teal Accent Line below header
  doc.setFillColor(13, 148, 136); // #0D9488
  doc.rect(0, 34, pageWidth, 1.5, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(settings.schoolName || 'ScholarLedger Public School', margin, 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `STUDENT FEE STATEMENT & PAYMENT HISTORY  |  Academic Year: ${settings.academicYear}`,
    margin,
    22
  );
  doc.text(`Generated on: ${formatDisplayDate(formatLocalDate())}`, margin, 28);

  // Highlighted Student Identity Box
  const boxY = 42;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, boxY, pageWidth - margin * 2, 34, 2.5, 2.5, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(student.studentName, margin + 5, boxY + 9);

  // Status label on top-right of student card
  doc.setFontSize(9.5);
  if (summary.status === 'Paid') {
    doc.setTextColor(21, 128, 61);
  } else if (summary.status === 'Partial') {
    doc.setTextColor(180, 83, 9);
  } else {
    doc.setTextColor(185, 28, 28);
  }
  doc.text(`Status: ${summary.status.toUpperCase()}`, pageWidth - margin - 5, boxY + 9, {
    align: 'right',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);

  const col1X = margin + 5;
  const col2X = margin + 68;
  const col3X = margin + 128;

  doc.text(`Father's Name: ${student.fatherName || '-'}`, col1X, boxY + 17);
  doc.text(`Admission No.: ${student.admissionNumber}`, col2X, boxY + 17);
  doc.text(
    `Class: ${summary.className}${student.section ? ` (${student.section})` : ''}`,
    col3X,
    boxY + 17
  );

  doc.text(`Mobile: ${student.mobileNumber || '-'}`, col1X, boxY + 23.5);
  doc.text(`Admission Date: ${formatDisplayDate(student.admissionDate)}`, col2X, boxY + 23.5);
  doc.text(`Student ID: ${student.id}`, col3X, boxY + 23.5);

  if (student.address) {
    doc.text(`Address: ${student.address.slice(0, 95)}`, col1X, boxY + 30);
  }

  // 3-Column Financial Summary Row (Total Fee, Paid/Jama Fee, Remaining/Baki Fee)
  const kpiY = 82;
  const gap = 4;
  const cardW = (pageWidth - margin * 2 - gap * 2) / 3;
  const cardH = 22;

  const kpis = [
    {
      label: 'TOTAL ANNUAL FEE',
      value: pdfCurrency(summary.totalFee, currency),
      bg: [241, 245, 249] as [number, number, number],
      border: [203, 213, 225] as [number, number, number],
      text: [15, 23, 42] as [number, number, number],
    },
    {
      label: 'PAID FEE (JAMA FEES)',
      value: pdfCurrency(summary.paidFee, currency),
      bg: [236, 253, 245] as [number, number, number],
      border: [167, 243, 208] as [number, number, number],
      text: [6, 95, 70] as [number, number, number],
    },
    {
      label: 'REMAINING FEE (BAKI FEES)',
      value: pdfCurrency(summary.remainingFee, currency),
      bg: [255, 251, 235] as [number, number, number],
      border: [253, 230, 138] as [number, number, number],
      text: [146, 64, 14] as [number, number, number],
    },
  ];

  kpis.forEach((kpi, index) => {
    const x = margin + index * (cardW + gap);
    doc.setFillColor(...kpi.bg);
    doc.setDrawColor(...kpi.border);
    doc.roundedRect(x, kpiY, cardW, cardH, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(kpi.label, x + 4, kpiY + 7);

    doc.setFontSize(13);
    doc.setTextColor(...kpi.text);
    doc.text(kpi.value, x + 4, kpiY + 16.5);
  });

  // Payment History Section Title
  const tableStartY = kpiY + cardH + 10;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`Complete Payment History (${studentPayments.length} Transaction(s))`, margin, tableStartY);

  if (studentPayments.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(100, 116, 139);
    doc.text('No fee payments have been recorded for this student yet.', margin, tableStartY + 8);
  } else {
    const bodyRows = studentPayments.map((p, idx) => [
      String(idx + 1),
      formatDisplayDate(p.paymentDate),
      p.transactionId,
      p.paymentMode,
      pdfCurrency(p.previousBalance, currency),
      pdfCurrency(p.amountPaid, currency),
      pdfCurrency(p.remainingBalance, currency),
      p.remarks || '-',
    ]);

    autoTable(doc, {
      startY: tableStartY + 4,
      margin: { left: margin, right: margin },
      head: [
        [
          '#',
          'Date',
          'Transaction ID',
          'Mode',
          'Prev. Balance',
          'Amount Paid',
          'Rem. Balance',
          'Remarks',
        ],
      ],
      body: bodyRows,
      foot: [
        [
          '',
          '',
          '',
          '',
          'Total Paid:',
          pdfCurrency(summary.paidFee, currency),
          `Due: ${pdfCurrency(summary.remainingFee, currency)}`,
          '',
        ],
      ],
      theme: 'grid',
      headStyles: {
        fillColor: [15, 23, 42],
        textColor: [255, 255, 255],
        fontSize: 8,
        fontStyle: 'bold',
      },
      bodyStyles: {
        fontSize: 8,
        textColor: [30, 41, 59],
      },
      footStyles: {
        fillColor: [241, 245, 249],
        textColor: [15, 23, 42],
        fontSize: 8.5,
        fontStyle: 'bold',
      },
      columnStyles: {
        0: { cellWidth: 8, halign: 'center' },
        1: { cellWidth: 22 },
        2: { cellWidth: 32 },
        3: { cellWidth: 18 },
        4: { halign: 'right', cellWidth: 24 },
        5: { halign: 'right', cellWidth: 24, fontStyle: 'bold', textColor: [6, 95, 70] },
        6: { halign: 'right', cellWidth: 24 },
        7: { cellWidth: 'auto' },
      },
    });
  }

  // Footer on every page
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    const pageHeight = doc.internal.pageSize.getHeight();
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 14, pageWidth - margin, pageHeight - 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${settings.schoolName} — Official Student Fee Statement`,
      margin,
      pageHeight - 8.5
    );
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - margin, pageHeight - 8.5, {
      align: 'right',
    });
  }

  const filename = `FeeStatement_${safeFilenamePart(student.studentName)}_${safeFilenamePart(
    student.admissionNumber
  )}.pdf`;

  return { doc, filename };
}

export function downloadStudentFeeStatementPdf(params: {
  summary: StudentFeeSummary;
  payments: PaymentRecord[];
  settings: AppSettings;
}): string {
  const { doc, filename } = buildStudentFeeStatementPdf(params);
  doc.save(filename);
  return filename;
}
