import { getDb } from '@/lib/db';
import { err, json, requireAuth } from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = requireAuth(req, ['teacher']);
  if (auth instanceof Response) return auth;
  if (!auth.refId) return err('No teacher record is linked to this account.', 403);
  const db = getDb();
  const teacherId = auth.refId;
  const url = new URL(req.url);
  const action = url.searchParams.get('action');

  const teacherRow = db.prepare('SELECT * FROM teachers WHERE id = ?').get(teacherId) as
    | { id: number; name: string; subject: string; phone: string; email: string; qualification: string; status: string }
    | undefined;
  if (!teacherRow) return err('Teacher record not found.', 404);
  const teacher = {
    id: teacherRow.id,
    name: teacherRow.name,
    subject: teacherRow.subject,
    phone: teacherRow.phone,
    email: teacherRow.email,
    qualification: teacherRow.qualification,
    status: teacherRow.status,
  };

  if (action === 'my-leaves') {
    const leaves = (
      db
        .prepare(
          `SELECT id, from_date, to_date, leave_type, reason, status, reviewer_note, created_at
           FROM teacher_leaves WHERE teacher_id = ? ORDER BY created_at DESC`
        )
        .all(teacherId) as {
        id: number;
        from_date: string;
        to_date: string;
        leave_type: string;
        reason: string;
        status: string;
        reviewer_note: string;
        created_at: string;
      }[]
    ).map((l) => ({
      id: l.id,
      fromDate: l.from_date,
      toDate: l.to_date,
      leaveType: l.leave_type,
      reason: l.reason,
      status: l.status,
      reviewerNote: l.reviewer_note,
      createdAt: l.created_at,
    }));
    return json({ ok: true, teacher, leaves });
  }

  if (action === 'my-documents') {
    const documents = (
      db
        .prepare(
          `SELECT id, doc_type, file_name, mime, size, path, uploaded_at
           FROM documents WHERE owner_type = 'teacher' AND owner_id = ?
           ORDER BY uploaded_at DESC`
        )
        .all(teacherId) as {
        id: number;
        doc_type: string;
        file_name: string;
        mime: string;
        size: number;
        path: string;
        uploaded_at: string;
      }[]
    ).map((d) => ({
      id: d.id,
      docType: d.doc_type,
      fileName: d.file_name,
      mime: d.mime,
      size: d.size,
      path: d.path,
      uploadedAt: d.uploaded_at,
    }));
    return json({ ok: true, teacher, documents });
  }

  // --- Classes: class teacher first, then lecture classes from the timetable ---
  const classMap = new Map<number, { id: number; name: string; section: string; role: 'classTeacher' | 'lecture'; subjects: Set<string> }>();
  const ctRows = db
    .prepare('SELECT id, name, section FROM classes WHERE teacher_id = ? ORDER BY name, section')
    .all(teacherId) as { id: number; name: string; section: string }[];
  for (const c of ctRows) {
    classMap.set(c.id, { id: c.id, name: c.name, section: c.section, role: 'classTeacher', subjects: new Set() });
  }
  const lectureRows = db
    .prepare(
      `SELECT DISTINCT t.class_id, c.name, c.section, t.subject
       FROM timetable t JOIN classes c ON c.id = t.class_id
       WHERE t.teacher_id = ?`
    )
    .all(teacherId) as { class_id: number; name: string; section: string; subject: string }[];
  for (const r of lectureRows) {
    const existing = classMap.get(r.class_id);
    if (existing) {
      if (r.subject) existing.subjects.add(r.subject);
    } else {
      classMap.set(r.class_id, {
        id: r.class_id,
        name: r.name,
        section: r.section,
        role: 'lecture',
        subjects: new Set(r.subject ? [r.subject] : []),
      });
    }
  }
  // Class-teacher classes with no timetable rows still list the teacher's own subject.
  for (const c of classMap.values()) {
    if (c.subjects.size === 0 && teacherRow.subject) c.subjects.add(teacherRow.subject);
  }
  const classes = [...classMap.values()]
    .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name) : a.role === 'classTeacher' ? -1 : 1))
    .map((c) => ({ id: c.id, name: c.name, section: c.section, role: c.role, subjects: [...c.subjects] }));
  const classIds = classes.map((c) => c.id);
  const roleByClass = new Map(classes.map((c) => [c.id, c.role]));

  // --- Students of those classes ---
  let students: {
    id: number;
    name: string;
    fatherName: string;
    parentName: string;
    parentPhone: string;
    classId: number | null;
    className: string;
    rollNo: string;
    photoPath: string;
    cardCode: string;
    status: string;
    role: 'classTeacher' | 'lecture';
  }[] = [];
  if (classIds.length > 0) {
    const placeholders = classIds.map(() => '?').join(',');
    students = (
      db
        .prepare(
          `SELECT s.id, s.name, s.father_name, s.parent_name, s.parent_phone, s.class_id,
                  c.name AS class_name, s.roll_no, s.photo_path, s.card_code, s.status
           FROM students s LEFT JOIN classes c ON c.id = s.class_id
           WHERE s.class_id IN (${placeholders}) ORDER BY c.name, c.section, s.roll_no, s.name`
        )
        .all(...classIds) as {
        id: number;
        name: string;
        father_name: string;
        parent_name: string;
        parent_phone: string;
        class_id: number | null;
        class_name: string | null;
        roll_no: string;
        photo_path: string;
        card_code: string;
        status: string;
      }[]
    ).map((s) => ({
      id: s.id,
      name: s.name,
      fatherName: s.father_name,
      parentName: s.parent_name,
      parentPhone: s.parent_phone,
      classId: s.class_id,
      className: s.class_name ?? '',
      rollNo: s.roll_no,
      photoPath: s.photo_path,
      cardCode: s.card_code,
      status: s.status,
      role: (s.class_id !== null && roleByClass.get(s.class_id)) || 'lecture',
    }));
  }
  const studentIds = students.map((s) => s.id);

  // --- Pending leaves: student leaves of my classes' students + my own teacher leaves ---
  let pendingLeaves: {
    id: number;
    kind: 'student' | 'teacher';
    studentId: number | null;
    studentName: string;
    teacherId: number | null;
    fromDate: string;
    toDate: string;
    leaveType: string;
    reason: string;
    status: string;
    reviewerNote: string;
    createdAt: string;
  }[] = [];
  if (studentIds.length > 0) {
    const placeholders = studentIds.map(() => '?').join(',');
    const sLeaves = db
      .prepare(
        `SELECT l.id, l.student_id, s.name AS student_name, l.from_date, l.to_date,
                l.leave_type, l.reason, l.status, l.reviewer_note, l.created_at
         FROM leaves l JOIN students s ON s.id = l.student_id
         WHERE l.status = 'pending' AND l.student_id IN (${placeholders})
         ORDER BY l.created_at DESC`
      )
      .all(...studentIds) as {
      id: number;
      student_id: number;
      student_name: string;
      from_date: string;
      to_date: string;
      leave_type: string;
      reason: string;
      status: string;
      reviewer_note: string;
      created_at: string;
    }[];
    pendingLeaves = sLeaves.map((l) => ({
      id: l.id,
      kind: 'student' as const,
      studentId: l.student_id,
      studentName: l.student_name,
      teacherId: null,
      fromDate: l.from_date,
      toDate: l.to_date,
      leaveType: l.leave_type,
      reason: l.reason,
      status: l.status,
      reviewerNote: l.reviewer_note,
      createdAt: l.created_at,
    }));
  }
  const myLeaves = (
    db
      .prepare(
        `SELECT id, from_date, to_date, leave_type, reason, status, reviewer_note, created_at
         FROM teacher_leaves WHERE teacher_id = ? ORDER BY created_at DESC`
      )
      .all(teacherId) as {
      id: number;
      from_date: string;
      to_date: string;
      leave_type: string;
      reason: string;
      status: string;
      reviewer_note: string;
      created_at: string;
    }[]
  ).map((l) => ({
    id: l.id,
    fromDate: l.from_date,
    toDate: l.to_date,
    leaveType: l.leave_type,
    reason: l.reason,
    status: l.status,
    reviewerNote: l.reviewer_note,
    createdAt: l.created_at,
  }));
  const myPendingLeaves = myLeaves
    .filter((l) => l.status === 'pending')
    .map((l) => ({
      id: l.id,
      kind: 'teacher' as const,
      studentId: null,
      studentName: teacherRow.name,
      teacherId,
      fromDate: l.fromDate,
      toDate: l.toDate,
      leaveType: l.leaveType,
      reason: l.reason,
      status: l.status,
      reviewerNote: l.reviewerNote,
      createdAt: l.createdAt,
    }));
  pendingLeaves = [...pendingLeaves, ...myPendingLeaves];

  // --- My timetable ---
  const timetable = (
    db
      .prepare(
        `SELECT t.id, t.class_id, c.name AS class_name, c.section, t.day, t.period,
                t.start_time, t.end_time, t.subject
         FROM timetable t JOIN classes c ON c.id = t.class_id
         WHERE t.teacher_id = ?
         ORDER BY CASE t.day
           WHEN 'Monday' THEN 1 WHEN 'Tuesday' THEN 2 WHEN 'Wednesday' THEN 3
           WHEN 'Thursday' THEN 4 WHEN 'Friday' THEN 5 WHEN 'Saturday' THEN 6
           ELSE 7 END, t.period ASC`
      )
      .all(teacherId) as {
      id: number;
      class_id: number;
      class_name: string;
      section: string;
      day: string;
      period: number;
      start_time: string;
      end_time: string;
      subject: string;
    }[]
  ).map((t) => ({
    id: t.id,
    classId: t.class_id,
    className: t.class_name,
    section: t.section,
    day: t.day,
    period: t.period,
    startTime: t.start_time,
    endTime: t.end_time,
    subject: t.subject,
  }));

  const stats = {
    totalClasses: classes.length,
    classTeacherClasses: classes.filter((c) => c.role === 'classTeacher').length,
    lectureClasses: classes.filter((c) => c.role === 'lecture').length,
    totalStudents: students.length,
    pendingLeaves: pendingLeaves.length,
    myLeavesPending: myPendingLeaves.length,
    periodsPerWeek: timetable.length,
  };

  return json({ ok: true, teacher, classes, students, pendingLeaves, myLeaves, timetable, stats });
}
