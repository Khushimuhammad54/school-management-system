import { getDb } from '@/lib/db';
import { json, requireAuth } from '@/lib/auth';
import { monthKey, todayISO } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const month = monthKey();
  const today = todayISO();

  const students = (db.prepare("SELECT COUNT(*) AS c FROM students WHERE status = 'active'").get() as { c: number }).c;
  const teachers = (db.prepare("SELECT COUNT(*) AS c FROM teachers WHERE status = 'active'").get() as { c: number }).c;
  const classes = (db.prepare('SELECT COUNT(*) AS c FROM classes').get() as { c: number }).c;
  const feesCollectedThisMonth = (
    db.prepare('SELECT COALESCE(SUM(paid_amount), 0) AS s FROM fees WHERE month = ?').get(month) as { s: number }
  ).s;
  const feesPending = (
    db.prepare("SELECT COALESCE(SUM(amount - paid_amount), 0) AS s FROM fees WHERE month = ? AND status != 'paid'").get(month) as { s: number }
  ).s;
  const attRows = db.prepare('SELECT status, COUNT(*) AS c FROM attendance WHERE date = ? GROUP BY status').all(today) as {
    status: string;
    c: number;
  }[];
  let present = 0;
  let absent = 0;
  for (const r of attRows) {
    if (r.status === 'present' || r.status === 'late') present += r.c;
    if (r.status === 'absent') absent += r.c;
  }
  const pendingLeaves =
    (db.prepare("SELECT COUNT(*) AS c FROM leaves WHERE status = 'pending'").get() as { c: number }).c +
    (db.prepare("SELECT COUNT(*) AS c FROM teacher_leaves WHERE status = 'pending'").get() as { c: number }).c;
  const upcomingExams = (db.prepare('SELECT COUNT(*) AS c FROM exams WHERE exam_date >= ?').get(today) as { c: number }).c;

  return json({
    ok: true,
    students,
    teachers,
    classes,
    feesCollectedThisMonth,
    feesPending,
    attendanceToday: { present, absent, total: present + absent },
    pendingLeaves,
    upcomingExams,
  });
}
