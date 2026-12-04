import { getDb } from '@/lib/db';
import { err, json, requireAuth } from '@/lib/auth';
import { todayISO } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Teacher's class ids (class teacher + timetable lecture classes). */
function teacherClassIds(db: ReturnType<typeof getDb>, teacherId: number): Set<number> {
  const ids = new Set<number>();
  for (const r of db.prepare('SELECT id FROM classes WHERE teacher_id = ?').all(teacherId) as { id: number }[]) ids.add(r.id);
  for (const r of db.prepare('SELECT DISTINCT class_id FROM timetable WHERE teacher_id = ?').all(teacherId) as { class_id: number }[]) {
    ids.add(r.class_id);
  }
  return ids;
}

export async function POST(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const body = (await req.json().catch(() => null)) as {
    code?: unknown;
    classId?: unknown;
    date?: unknown;
  } | null;
  const code = String(body?.code ?? '').trim();
  if (!code) return err('Please provide a card code.', 400);
  const date = String(body?.date ?? '') || todayISO();
  const classId = body?.classId != null && body.classId !== '' ? Number(body.classId) : null;

  // Resolve the code against students.card_code (trimmed, case-insensitive).
  const student = db
    .prepare(
      `SELECT s.id, s.name, s.class_id, s.roll_no, s.photo_path, c.name AS class_name
       FROM students s LEFT JOIN classes c ON c.id = s.class_id
       WHERE UPPER(TRIM(s.card_code)) = UPPER(?)`
    )
    .get(code) as
    | { id: number; name: string; class_id: number | null; roll_no: string; photo_path: string; class_name: string | null }
    | undefined;
  if (!student) return err('No student was found for this card code.', 404);

  if (auth.role === 'teacher') {
    if (!auth.refId) return err('No teacher record is linked to this account.', 403);
    const allowed = teacherClassIds(db, auth.refId);
    if (classId !== null && !allowed.has(classId)) {
      return err('You can only mark attendance for your own classes.', 403);
    }
    if (student.class_id === null || !allowed.has(student.class_id)) {
      return err('This student is not in one of your classes.', 403);
    }
  }
  if (classId !== null && student.class_id !== null && student.class_id !== classId) {
    return err('This student is not in the selected class.', 400);
  }
  const effectiveClassId = classId ?? student.class_id;

  const existing = db
    .prepare('SELECT id, status FROM attendance WHERE student_id = ? AND date = ?')
    .get(student.id, date) as { id: number; status: string } | undefined;
  if (existing) {
    return json({
      ok: true,
      alreadyMarked: true,
      student: {
        id: student.id,
        name: student.name,
        className: student.class_name ?? '',
        rollNo: student.roll_no,
        photoPath: student.photo_path,
      },
      status: existing.status,
    });
  }

  db.prepare(
    `INSERT INTO attendance (student_id, class_id, date, status, method, marked_by)
     VALUES (?, ?, ?, 'present', 'card', ?)`
  ).run(student.id, effectiveClassId, date, auth.id);

  return json({
    ok: true,
    alreadyMarked: false,
    student: {
      id: student.id,
      name: student.name,
      className: student.class_name ?? '',
      rollNo: student.roll_no,
      photoPath: student.photo_path,
    },
  });
}
