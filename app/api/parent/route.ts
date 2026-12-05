import { getDb } from '@/lib/db';
import { err, json, requireAuth } from '@/lib/auth';
import { buildStudentPayload, isLinkedChild } from '@/lib/studentPayload';
import { buildParentPayload } from '@/lib/parentPayload';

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

  const parentPayload = buildParentPayload(db, auth.id);
  if (!parentPayload) return err('Parent account not found.', 404);
  const { children, totalFeesDue } = parentPayload;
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
