import { getDb } from '@/lib/db';
import { err, requireAuth, type SessionUser } from '@/lib/auth';
import { monthLabel } from '@/lib/utils';
import { buildChallanPdf, type ChallanData } from '@/lib/pdf';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function challanDataForFee(feeId: number): ChallanData | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT f.*, s.name AS student_name, s.father_name, s.roll_no,
              c.name AS class_name, c.section AS class_section
       FROM fees f JOIN students s ON s.id = f.student_id
       LEFT JOIN classes c ON c.id = s.class_id WHERE f.id = ?`
    )
    .get(feeId) as
    | {
        student_id: number;
        month: string;
        amount: number;
        paid_amount: number;
        status: string;
        student_name: string;
        father_name: string;
        roll_no: string;
        class_name: string | null;
        class_section: string | null;
      }
    | undefined;
  if (!row) return null;
  const settings = db.prepare('SELECT academy_name, address, phone FROM settings WHERE id = 1').get() as
    | { academy_name: string; address: string; phone: string }
    | undefined;
  const balance = Math.max(0, row.amount - (row.paid_amount || 0));
  return {
    academyName: settings?.academy_name || 'My Academy',
    address: settings?.address || '',
    phone: settings?.phone || '',
    studentName: row.student_name,
    fatherName: row.father_name || '',
    className: row.class_name ? `${row.class_name}${row.class_section ? ` (${row.class_section})` : ''}` : '',
    rollNo: row.roll_no || '',
    month: monthLabel(row.month),
    amount: row.amount,
    paidAmount: row.paid_amount || 0,
    balance,
    status: row.status === 'paid' ? 'paid' : row.status === 'partial' ? 'partial' : 'unpaid',
  };
}

function canViewFee(user: SessionUser, feeId: number): boolean {
  if (user.role === 'admin') return true;
  const db = getDb();
  const row = db
    .prepare('SELECT f.student_id, s.class_id FROM fees f JOIN students s ON s.id = f.student_id WHERE f.id = ?')
    .get(feeId) as { student_id: number; class_id: number } | undefined;
  if (!row) return false;
  if (user.role === 'student') return row.student_id === user.refId;
  if (user.role === 'parent') {
    const link = db
      .prepare('SELECT id FROM parent_children WHERE parent_user_id = ? AND student_id = ?')
      .get(user.id, row.student_id);
    return !!link;
  }
  if (user.role === 'teacher') {
    const own = db.prepare('SELECT id FROM classes WHERE teacher_id = ? AND id = ?').get(user.refId || 0, row.class_id);
    if (own) return true;
    const tt = db.prepare('SELECT id FROM timetable WHERE teacher_id = ? AND class_id = ?').get(user.refId || 0, row.class_id);
    return !!tt;
  }
  return false;
}

export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher', 'student', 'parent']);
  if (auth instanceof Response) return auth;
  const user: SessionUser = auth;
  const feeId = Number(new URL(req.url).searchParams.get('feeId') || 0);
  if (!feeId) return err('Please provide a feeId.');
  if (!canViewFee(user, feeId)) return err('You do not have access to this challan.', 403);
  const data = challanDataForFee(feeId);
  if (!data) return err('Fee challan not found.', 404);
  const pdf = buildChallanPdf(data);
  return new Response(pdf as unknown as BodyInit, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="challan-${feeId}.pdf"`,
      'Content-Length': String(pdf.length),
    },
  });
}
