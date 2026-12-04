import { jsPDF } from 'jspdf';
import { amountInWords, commentFromPct, formatPKR } from './utils';

export interface ChallanData {
  academyName: string;
  address: string;
  phone: string;
  studentName: string;
  fatherName: string;
  className: string;
  rollNo: string;
  month: string; // display label, e.g. "December 2026"
  amount: number;
  paidAmount: number;
  balance: number;
  status: 'paid' | 'partial' | 'unpaid';
}

export interface ReportCardSubject {
  subject: string;
  obtained: number;
  total: number;
  pct: number;
  grade: string;
}

export interface ReportCardData {
  academyName: string;
  studentName: string;
  fatherName: string;
  className: string;
  rollNo: string;
  classTeacher: string;
  scopeLabel: string;
  subjects: ReportCardSubject[];
  grandObtained: number;
  grandTotal: number;
  overallPct: number;
  overallGrade: string;
  position: number | null;
  totalStudents: number;
  attendancePct: number | null;
}

const PAGE_W = 210;
const MARGIN = 12;

function statusLabel(status: ChallanData['status']): string {
  return status === 'paid' ? 'PAID' : status === 'partial' ? 'PARTIAL' : 'UNPAID';
}

function statusColor(status: ChallanData['status']): [number, number, number] {
  if (status === 'paid') return [21, 128, 61];
  if (status === 'partial') return [180, 83, 9];
  return [185, 28, 28];
}

function drawChallanCopy(doc: jsPDF, c: ChallanData, copyLabel: string, y0: number, height: number): void {
  const x = MARGIN;
  const w = PAGE_W - MARGIN * 2;
  const [sr, sg, sb] = statusColor(c.status);

  // Header: academy name (left) + copy label (right)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(15, 23, 42);
  doc.text(c.academyName || 'My Academy', x, y0 + 7);
  doc.setFontSize(11);
  doc.setTextColor(sr, sg, sb);
  doc.text(copyLabel, PAGE_W - MARGIN, y0 + 7, { align: 'right' });
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  const contact = [c.address, c.phone].filter(Boolean).join('  |  ');
  if (contact) doc.text(contact, x, y0 + 13);
  doc.text('Fee Challan', PAGE_W - MARGIN, y0 + 13, { align: 'right' });

  // Dashed separator under header
  doc.setDrawColor(148, 163, 184);
  doc.setLineDashPattern([2, 2], 0);
  doc.line(x, y0 + 17, x + w, y0 + 17);
  doc.setLineDashPattern([], 0);

  // Student details — two columns
  const col2x = x + 105;
  const rowH = 7;
  let y = y0 + 25;
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.text('Student Name', x, y);
  doc.text('Class', col2x, y);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.text(c.studentName, x, y + 5);
  doc.text(c.className, col2x, y + 5);
  y += rowH + 6;
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text('Father Name', x, y);
  doc.text('Roll No', col2x, y);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.text(c.fatherName || '-', x, y + 5);
  doc.text(c.rollNo || '-', col2x, y + 5);
  y += rowH + 6;
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text('Fee Month', x, y);
  doc.text('Status', col2x, y);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.text(c.month, x, y + 5);
  doc.setTextColor(sr, sg, sb);
  doc.text(statusLabel(c.status), col2x, y + 5);
  doc.setTextColor(15, 23, 42);
  y += rowH + 8;

  // Amounts row
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text('Fee Amount', x, y);
  doc.text('Paid Amount', x + 62, y);
  doc.text('Balance Due', x + 124, y);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(formatPKR(c.amount), x, y + 6);
  doc.text(formatPKR(c.paidAmount), x + 62, y + 6);
  doc.setTextColor(sr, sg, sb);
  doc.text(formatPKR(c.balance), x + 124, y + 6);
  doc.setTextColor(15, 23, 42);
  y += 13;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text('Amount in words:', x, y);
  doc.setTextColor(15, 23, 42);
  doc.text(amountInWords(c.amount), x + 32, y);
  void height;
}

/** One A4 page with THREE copies stacked vertically (Bank / Academy / Student). */
export function buildChallanPdf(c: ChallanData): Buffer {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const copyH = 88;
  const labels = ['BANK COPY', 'ACADEMY COPY', 'STUDENT COPY'];
  labels.forEach((label, i) => {
    const y0 = 8 + i * (copyH + 5);
    drawChallanCopy(doc, c, label, y0, copyH);
    if (i < 2) {
      // Dashed cut line between copies
      const cutY = y0 + copyH + 2.5;
      doc.setDrawColor(100, 116, 139);
      doc.setLineDashPattern([4, 3], 0);
      doc.line(MARGIN, cutY, PAGE_W - MARGIN, cutY);
      doc.setLineDashPattern([], 0);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text('Cut here', PAGE_W - MARGIN, cutY - 1, { align: 'right' });
    }
  });
  return Buffer.from(doc.output('arraybuffer'));
}

/** Multi-page PDF: one 3-copy page per student challan. */
export function buildChallanAllPdf(challans: ChallanData[]): Buffer {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const copyH = 88;
  const labels = ['BANK COPY', 'ACADEMY COPY', 'STUDENT COPY'];
  challans.forEach((c, ci) => {
    if (ci > 0) doc.addPage();
    labels.forEach((label, i) => {
      const y0 = 8 + i * (copyH + 5);
      drawChallanCopy(doc, c, label, y0, copyH);
      if (i < 2) {
        const cutY = y0 + copyH + 2.5;
        doc.setDrawColor(100, 116, 139);
        doc.setLineDashPattern([4, 3], 0);
        doc.line(MARGIN, cutY, PAGE_W - MARGIN, cutY);
        doc.setLineDashPattern([], 0);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text('Cut here', PAGE_W - MARGIN, cutY - 1, { align: 'right' });
      }
    });
  });
  return Buffer.from(doc.output('arraybuffer'));
}

/** A4 report card mirroring the screen exactly. */
export function buildReportCardPdf(d: ReportCardData): Buffer {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const x = MARGIN;
  const w = PAGE_W - MARGIN * 2;
  let y = 16;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  doc.text(d.academyName || 'My Academy', PAGE_W / 2, y, { align: 'center' });
  y += 7;
  doc.setFontSize(13);
  doc.text('Report Card', PAGE_W / 2, y, { align: 'center' });
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.text(d.scopeLabel || 'Sab Exams (Complete Record)', PAGE_W / 2, y, { align: 'center' });
  y += 4;
  doc.setDrawColor(29, 78, 216);
  doc.setLineWidth(0.6);
  doc.line(x, y, x + w, y);
  doc.setLineWidth(0.2);
  y += 8;

  // Student info — two columns
  const col2x = x + 98;
  doc.setFontSize(10);
  const info: Array<[string, string, string, string]> = [
    ['Student Name', d.studentName, 'Class', d.className],
    ['Father Name', d.fatherName || '-', 'Roll No', d.rollNo || '-'],
    ['Class Teacher', d.classTeacher || '-', 'Position', d.position ? `${d.position} of ${d.totalStudents}` : '-'],
  ];
  for (const [l1, v1, l2, v2] of info) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(l1, x, y);
    doc.text(l2, col2x, y);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(v1, x + 30, y);
    doc.text(v2, col2x + 30, y);
    y += 7;
  }
  y += 4;

  // Table header — header is just "Subject"
  const cols = [
    { label: 'Subject', x: x, w: 78 },
    { label: 'Obtained', x: x + 78, w: 28 },
    { label: 'Total', x: x + 106, w: 24 },
    { label: '%', x: x + 130, w: 22 },
    { label: 'Grade', x: x + 152, w: 34 },
  ];
  const rowH = 8;
  doc.setFillColor(29, 78, 216);
  doc.rect(x, y, w, rowH, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(255, 255, 255);
  for (const col of cols) {
    doc.text(col.label, col.x + 3, y + 5.5);
  }
  y += rowH;

  // Subject rows — subject name ONLY, no exam title/date, no per-subject comment
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(15, 23, 42);
  if (d.subjects.length === 0) {
    doc.text('No results recorded in this scope.', x + 3, y + 5.5);
    y += rowH;
  }
  d.subjects.forEach((s, i) => {
    if (i % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(x, y, w, rowH, 'F');
    }
    doc.setTextColor(15, 23, 42);
    doc.text(s.subject, cols[0].x + 3, y + 5.5);
    doc.text(String(s.obtained), cols[1].x + 3, y + 5.5);
    doc.text(String(s.total), cols[2].x + 3, y + 5.5);
    doc.text(`${s.pct}%`, cols[3].x + 3, y + 5.5);
    doc.text(s.grade, cols[4].x + 3, y + 5.5);
    y += rowH;
  });
  // Table border
  doc.setDrawColor(226, 232, 240);
  doc.rect(x, y - (d.subjects.length > 0 ? d.subjects.length : 1) * rowH - rowH, w, (d.subjects.length > 0 ? d.subjects.length : 1) * rowH + rowH);

  // Grand total
  y += 3;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`Grand Total: ${d.grandObtained} / ${d.grandTotal}`, x, y);
  y += 7;
  doc.text(`Overall Percentage: ${d.overallPct}%`, x, y);
  y += 7;
  doc.text(`Overall Grade: ${d.overallGrade}`, x, y);
  y += 10;

  // ONE overall Teacher's Comment
  doc.setFontSize(10);
  doc.setTextColor(100, 116, 139);
  doc.setFont('helvetica', 'normal');
  doc.text("Teacher's Comment", x, y);
  y += 6;
  doc.setTextColor(15, 23, 42);
  const comment = commentFromPct(d.overallPct);
  const lines = doc.splitTextToSize(comment, w);
  for (const line of lines) {
    doc.text(line, x, y);
    y += 6;
  }
  y += 4;
  // Class position + attendance as % only (no bottom attendance line)
  doc.setFont('helvetica', 'bold');
  doc.text(`Class Position: ${d.position ? `${d.position} of ${d.totalStudents}` : 'Not ranked'}`, x, y);
  y += 7;
  doc.text(`Attendance: ${d.attendancePct === null ? 'Not recorded' : `${d.attendancePct}%`}`, x, y);

  return Buffer.from(doc.output('arraybuffer'));
}
