import { getDb } from '@/lib/db';
import { err, json, requireAuth } from '@/lib/auth';
import { buildTeacherPayload } from '@/lib/teacherPayload';
import { buildStudentPayload } from '@/lib/studentPayload';
import { buildParentPayload } from '@/lib/parentPayload';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/view-as — admin-only "view panel as" data.
 *
 * ?action=list
 *   Picker data for the admin View Panels tab: all teachers, students and
 *   parent accounts (no passwords or session data).
 *
 * ?type=teacher&id=<teacherId>
 *   The exact payload /api/teacher returns for that teacher.
 * ?type=student&id=<studentId>
 *   The exact payload /api/student returns for that student.
 * ?type=parent&id=<parentUserId>
 *   The parent overview (children + total fees due) plus the full student
 *   payload of every linked child, so the Parent Panel renders as the
 *   parent sees it.
 *
 * Only admins may call this endpoint. It is read-only — it never changes
 * data — and the panels rendered from it hide every write action.
 */
export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const url = new URL(req.url);
  const action = url.searchParams.get('action');
  const type = url.searchParams.get('type') || '';
  const id = Number(url.searchParams.get('id') || 0);

  if (action === 'list') {
    const teachers = db
      .prepare(
        `SELECT t.id, t.name, t.subject, u.username
         FROM teachers t LEFT JOIN users u ON u.role = 'teacher' AND u.ref_id = t.id
         WHERE t.status = 'active' ORDER BY t.name`
      )
      .all() as { id: number; name: string; subject: string; username: string | null }[];
    const students = db
      .prepare(
        `SELECT s.id, s.name, s.roll_no, c.name AS class_name
         FROM students s LEFT JOIN classes c ON c.id = s.class_id
         WHERE s.status = 'active' ORDER BY s.name`
      )
      .all() as { id: number; name: string; roll_no: string; class_name: string | null }[];
    const parents = db
      .prepare(
        `SELECT u.id, u.username, u.display_name,
                (SELECT COUNT(*) FROM parent_children pc WHERE pc.parent_user_id = u.id) AS children_count
         FROM users u WHERE u.role = 'parent' AND u.is_active = 1 ORDER BY u.display_name, u.username`
      )
      .all() as { id: number; username: string; display_name: string; children_count: number }[];
    return json({
      ok: true,
      teachers: teachers.map((t) => ({ id: t.id, name: t.name, subject: t.subject, username: t.username ?? '' })),
      students: students.map((s) => ({ id: s.id, name: s.name, rollNo: s.roll_no, className: s.class_name ?? '' })),
      parents: parents.map((p) => ({ id: p.id, username: p.username, displayName: p.display_name, childrenCount: p.children_count })),
    });
  }

  if (!type || !Number.isFinite(id) || id <= 0) {
    return err('Please specify a valid type (teacher, student or parent) and id.', 400);
  }

  if (type === 'teacher') {
    const payload = buildTeacherPayload(db, id);
    if (!payload) return err('Teacher not found.', 404);
    return json({ ok: true, type: 'teacher', ...payload });
  }

  if (type === 'student') {
    const payload = buildStudentPayload(db, id);
    if (!payload) return err('Student not found.', 404);
    return json({ ok: true, type: 'student', ...payload });
  }

  if (type === 'parent') {
    const parentPayload = buildParentPayload(db, id);
    if (!parentPayload) return err('Parent account not found.', 404);
    const childPayloads: Record<number, ReturnType<typeof buildStudentPayload>> = {};
    for (const child of parentPayload.children) {
      childPayloads[child.studentId] = buildStudentPayload(db, child.studentId);
    }
    return json({ ok: true, type: 'parent', ...parentPayload, childPayloads });
  }

  return err('Unknown type. Use teacher, student or parent.', 400);
}
