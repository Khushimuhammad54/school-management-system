import fs from 'node:fs';
import path from 'node:path';
import { getDb, UPLOAD_DIR } from '@/lib/db';
import { err, json, requireAuth } from '@/lib/auth';
import { todayISO, uid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ALLOWED_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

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
  const form = await req.formData().catch(() => null);
  if (!form) return err('Invalid form data.', 400);
  const studentId = Number(form.get('studentId'));
  const classIdRaw = form.get('classId');
  const classId = classIdRaw != null && classIdRaw !== '' ? Number(classIdRaw) : null;
  const date = String(form.get('date') ?? '') || todayISO();
  const photo = form.get('photo');

  if (!Number.isFinite(studentId)) return err('Please select a student.', 400);
  if (!(photo instanceof File) || photo.size === 0) return err('Please capture a photo first.', 400);
  const ext = ALLOWED_EXT[photo.type];
  if (!ext) return err('Photo must be a JPEG, PNG or WebP image.', 400);
  if (photo.size > 8 * 1024 * 1024) return err('Photo must be smaller than 8 MB.', 400);

  const student = db
    .prepare(
      `SELECT s.id, s.name, s.class_id, s.roll_no, s.photo_path, c.name AS class_name
       FROM students s LEFT JOIN classes c ON c.id = s.class_id WHERE s.id = ?`
    )
    .get(studentId) as
    | { id: number; name: string; class_id: number | null; roll_no: string; photo_path: string; class_name: string | null }
    | undefined;
  if (!student) return err('Student not found.', 404);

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

  // Save the snapshot under the uploads directory.
  const dir = path.join(UPLOAD_DIR, 'attendance-snapshots');
  fs.mkdirSync(dir, { recursive: true });
  const fileName = `${uid('snap-')}${ext}`;
  const relPath = `attendance-snapshots/${fileName}`;
  const buf = Buffer.from(await photo.arrayBuffer());
  fs.writeFileSync(path.join(dir, fileName), buf);

  const existing = db
    .prepare('SELECT id FROM attendance WHERE student_id = ? AND date = ?')
    .get(student.id, date) as { id: number } | undefined;
  if (existing) {
    db.prepare(
      `UPDATE attendance SET status = 'present', method = 'photo', snapshot_path = ?,
       class_id = ?, marked_by = ? WHERE id = ?`
    ).run(relPath, effectiveClassId, auth.id, existing.id);
    return json({
      ok: true,
      alreadyMarked: true,
      student: { id: student.id, name: student.name, className: student.class_name ?? '', rollNo: student.roll_no, photoPath: student.photo_path },
    });
  }
  db.prepare(
    `INSERT INTO attendance (student_id, class_id, date, status, method, snapshot_path, marked_by)
     VALUES (?, ?, ?, 'present', 'photo', ?, ?)`
  ).run(student.id, effectiveClassId, date, relPath, auth.id);

  return json({
    ok: true,
    alreadyMarked: false,
    student: { id: student.id, name: student.name, className: student.class_name ?? '', rollNo: student.roll_no, photoPath: student.photo_path },
  });
}
