import { getDb } from '@/lib/db';
import { err, json, requireAuth } from '@/lib/auth';
import { buildStudentPayload, isLinkedChild, STUDENT_DOC_CHECKLIST } from '@/lib/studentPayload';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = requireAuth(req, ['parent']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const url = new URL(req.url);
  const childIdParam = url.searchParams.get('childId');

  // Full student portal payload for one linked child.
  if (childIdParam) {
    const childId = Number(childIdParam);
    if (!Number.isFinite(childId) || !isLinkedChild(db, auth.id, childId)) {
      return err('This student is not linked to your parent account.', 403);
    }
    const payload = buildStudentPayload(db, childId);
    if (!payload) return err('Student not found.', 404);
    return json({ ok: true, ...payload });
  }

  const linked = db
    .prepare(
      `SELECT s.id, s.name, s.roll_no, s.photo_path, c.name AS class_name
       FROM parent_children pc
       JOIN students s ON s.id = pc.student_id
       LEFT JOIN classes c ON c.id = s.class_id
       WHERE pc.parent_user_id = ? ORDER BY s.name`
    )
    .all(auth.id) as {
    id: number;
    name: string;
    roll_no: string;
    photo_path: string;
    class_name: string | null;
  }[];

  const children = linked.map((s) => {
    const att = db
      .prepare(`SELECT status FROM attendance WHERE student_id = ?`)
      .all(s.id) as { status: string }[];
    const present = att.filter((a) => a.status === 'present').length;
    const attendancePct = att.length ? Math.round((present / att.length) * 1000) / 10 : 0;
    const feeDue = (
      db
        .prepare(`SELECT COALESCE(SUM(amount - paid_amount), 0) AS due FROM fees WHERE student_id = ? AND status != 'paid'`)
        .get(s.id) as { due: number }
    ).due;
    const pendingLeaves = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM leaves WHERE student_id = ? AND status = 'pending'`)
        .get(s.id) as { c: number }
    ).c;
    const uploaded = new Set(
      (
        db
          .prepare(`SELECT doc_type FROM documents WHERE owner_type = 'student' AND owner_id = ?`)
          .all(s.id) as { doc_type: string }[]
      ).map((d) => d.doc_type)
    );
    const missingDocs = STUDENT_DOC_CHECKLIST.filter((t) => !uploaded.has(t));
    return {
      studentId: s.id,
      name: s.name,
      className: s.class_name ?? '',
      rollNo: s.roll_no,
      photoPath: s.photo_path,
      attendancePct,
      feeDue,
      pendingLeaves,
      missingDocs,
    };
  });

  const totalFeesDue = children.reduce((sum, c) => sum + c.feeDue, 0);
  return json({ ok: true, children, totalFeesDue });
}

export async function POST(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const body = (await req.json().catch(() => null)) as {
    parentUserId?: unknown;
    studentId?: unknown;
  } | null;
  const url = new URL(req.url);
  const action = url.searchParams.get('action') || '';
  // Support both /api/parent/link and /api/parent/unlink style paths via ?action=, plus body action.
  const act = action || (body as { action?: string } | null)?.action || '';
  if (act !== 'link' && act !== 'unlink') {
    return err('Unknown action. Use ?action=link or ?action=unlink.', 400);
  }
  const parentUserId = Number(body?.parentUserId);
  const studentId = Number(body?.studentId);
  if (!Number.isFinite(parentUserId) || !Number.isFinite(studentId)) {
    return err('parentUserId and studentId are required.', 400);
  }
  const parentUser = db.prepare(`SELECT id, role FROM users WHERE id = ?`).get(parentUserId) as
    | { id: number; role: string }
    | undefined;
  if (!parentUser || parentUser.role !== 'parent') return err('Parent account not found.', 404);
  const student = db.prepare('SELECT id FROM students WHERE id = ?').get(studentId) as { id: number } | undefined;
  if (!student) return err('Student not found.', 404);

  if (act === 'link') {
    db.prepare('INSERT OR IGNORE INTO parent_children (parent_user_id, student_id) VALUES (?, ?)').run(parentUserId, studentId);
    return json({ ok: true, linked: true });
  }
  db.prepare('DELETE FROM parent_children WHERE parent_user_id = ? AND student_id = ?').run(parentUserId, studentId);
  return json({ ok: true, linked: false });
}
