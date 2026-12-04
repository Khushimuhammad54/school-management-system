import { getDb } from '@/lib/db';
import { err, requireAuth, type SessionUser } from '@/lib/auth';
import { monthKey, monthLabel } from '@/lib/utils';
import { buildChallanAllPdf, type ChallanData } from '@/lib/pdf';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher']);
  if (auth instanceof Response) return auth;
  const user: SessionUser = auth;
  const db = getDb();
  const month = new URL(req.url).searchParams.get('month') || monthKey();

  let rows: {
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
    class_id: number;
  }[];
  if (user.role === 'teacher') {
    const classIds = [
      ...((db.prepare('SELECT id FROM classes WHERE teacher_id = ?').all(user.refId || 0) as { id: number }[]).map((r) => r.id)),
      ...((db.prepare('SELECT DISTINCT class_id FROM timetable WHERE teacher_id = ?').all(user.refId || 0) as { class_id: number }[]).map(
        (r) => r.class_id
      )),
    ];
    const uniq = [...new Set(classIds)];
    if (uniq.length === 0) return err('You have no classes assigned.', 403);
    rows = db
      .prepare(
        `SELECT f.*, s.name AS student_name, s.father_name, s.roll_no, s.class_id,
                c.name AS class_name, c.section AS class_section
         FROM fees f JOIN students s ON s.id = f.student_id
         LEFT JOIN classes c ON c.id = s.class_id
         WHERE f.month = ? AND s.class_id IN (${uniq.map(() => '?').join(',')})
         ORDER BY s.name ASC`
      )
      .all(month, ...uniq) as typeof rows;
  } else {
    rows = db
      .prepare(
        `SELECT f.*, s.name AS student_name, s.father_name, s.roll_no, s.class_id,
                c.name AS class_name, c.section AS class_section
         FROM fees f JOIN students s ON s.id = f.student_id
         LEFT JOIN classes c ON c.id = s.class_id
         WHERE f.month = ? ORDER BY s.name ASC`
      )
      .all(month) as typeof rows;
  }
  if (rows.length === 0) return err(`No fee challans found for ${monthLabel(month)}.`, 404);

  const settings = db.prepare('SELECT academy_name, address, phone FROM settings WHERE id = 1').get() as
    | { academy_name: string; address: string; phone: string }
    | undefined;
  const challans: ChallanData[] = rows.map((row) => ({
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
    balance: Math.max(0, row.amount - (row.paid_amount || 0)),
    status: row.status === 'paid' ? 'paid' : row.status === 'partial' ? 'partial' : 'unpaid',
  }));
  const pdf = buildChallanAllPdf(challans);
  return new Response(pdf as unknown as BodyInit, {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="challans-${month}.pdf"`,
      'Content-Length': String(pdf.length),
    },
  });
}
