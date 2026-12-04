import { getDb } from '@/lib/db';
import { err, json, requireAuth } from '@/lib/auth';
import { buildStudentPayload, isLinkedChild } from '@/lib/studentPayload';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = requireAuth(req, ['student', 'parent']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const url = new URL(req.url);
  const studentIdParam = url.searchParams.get('studentId');
  let studentId: number | null = null;

  if (auth.role === 'student') {
    if (!auth.refId) return err('No student record is linked to this account.', 403);
    if (studentIdParam && Number(studentIdParam) !== auth.refId) {
      return err('You can only view your own record.', 403);
    }
    studentId = auth.refId;
  } else {
    // Parent: only a linked child, verified server-side.
    if (!studentIdParam) return err('Please select a child first.', 400);
    studentId = Number(studentIdParam);
    if (!Number.isFinite(studentId) || !isLinkedChild(db, auth.id, studentId)) {
      return err('This student is not linked to your parent account.', 403);
    }
  }

  const payload = buildStudentPayload(db, studentId);
  if (!payload) return err('Student not found.', 404);
  return json({ ok: true, ...payload });
}
