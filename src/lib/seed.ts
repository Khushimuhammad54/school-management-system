import type { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';

/**
 * Seed data (demo / sample only — replace with your real data).
 * Parent phones below are clearly-sample numbers (03000000001 / 03000000002).
 * Demo logins (passwords are demo-only, change them after setup):
 *   teacher  ahmed.raza   / teacher123
 *   student  ali.khan.01  / student123
 *   student  fatima.noor.02 / student123
 *   parent   parent.demo  / parent123  (linked to both sample students)
 * The Administrator account is NOT seeded — it is created on the
 * first-run setup screen.
 */
export function seedIfEmpty(db: DatabaseSync): void {
  const count = (db.prepare('SELECT COUNT(*) AS c FROM students').get() as { c: number }).c;
  if (count > 0) return;

  const hash = (pw: string) => bcrypt.hashSync(pw, 10);

  const teacher = db
    .prepare(
      `INSERT INTO teachers (name, subject, phone, email, qualification, salary, join_date, address)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      'Ahmed Raza',
      'Mathematics',
      '03000000000',
      'ahmed.raza@academy.demo',
      'M.Sc Mathematics',
      60000,
      '2026-12-05',
      'Lahore'
    );
  const teacherId = Number(teacher.lastInsertRowid);

  const cls = db
    .prepare('INSERT INTO classes (name, section, monthly_fee, teacher_id) VALUES (?, ?, ?, ?)')
    .run('Class 9', 'A', 3000, teacherId);
  const classId = Number(cls.lastInsertRowid);

  const insStudent = db.prepare(
    `INSERT INTO students (name, father_name, parent_name, parent_phone, class_id, roll_no,
      admission_date, monthly_fee, address, card_code)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const ali = insStudent.run(
    'Ali Khan',
    'Muhammad Khan',
    'Muhammad Khan',
    '03000000001',
    classId,
    '01',
    '2026-12-05',
    3000,
    'Lahore',
    'ACAD-00001'
  );
  const fatima = insStudent.run(
    'Fatima Noor',
    'Noor Ahmed',
    'Noor Ahmed',
    '03000000002',
    classId,
    '02',
    '2026-12-05',
    3000,
    'Lahore',
    'ACAD-00002'
  );
  const aliId = Number(ali.lastInsertRowid);
  const fatimaId = Number(fatima.lastInsertRowid);

  // December 2026 fee challans (unpaid)
  const insFee = db.prepare(
    'INSERT INTO fees (student_id, month, amount, paid_amount, status) VALUES (?, ?, ?, 0, ?)'
  );
  insFee.run(aliId, '2026-12', 3000, 'unpaid');
  insFee.run(fatimaId, '2026-12', 3000, 'unpaid');

  // Monthly Test — December 2026 (one exam row per subject, as in the live app)
  const insExam = db.prepare(
    `INSERT INTO exams (title, class_id, subject, exam_type, exam_date, total_marks)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const maths = insExam.run('Monthly Test - December 2026', classId, 'Mathematics', 'monthly', '2026-12-05', 100);
  const english = insExam.run('Monthly Test - December 2026', classId, 'English', 'monthly', '2026-12-05', 100);
  const science = insExam.run('Monthly Test - December 2026', classId, 'Science', 'monthly', '2026-12-05', 100);

  const insResult = db.prepare(
    'INSERT INTO results (exam_id, student_id, obtained_marks) VALUES (?, ?, ?)'
  );
  insResult.run(Number(maths.lastInsertRowid), aliId, 85);
  insResult.run(Number(english.lastInsertRowid), aliId, 78);
  insResult.run(Number(science.lastInsertRowid), aliId, 92);

  // Demo logins
  const insUser = db.prepare(
    `INSERT INTO users (username, password_hash, role, ref_id, display_name, phone)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  insUser.run('ahmed.raza', hash('teacher123'), 'teacher', teacherId, 'Ahmed Raza', '03000000000');
  insUser.run('ali.khan.01', hash('student123'), 'student', aliId, 'Ali Khan', '03000000001');
  insUser.run('fatima.noor.02', hash('student123'), 'student', fatimaId, 'Fatima Noor', '03000000002');
  const parent = insUser.run('parent.demo', hash('parent123'), 'parent', null, 'Parent (Demo)', '03000000001');
  const parentId = Number(parent.lastInsertRowid);
  const insLink = db.prepare('INSERT INTO parent_children (parent_user_id, student_id) VALUES (?, ?)');
  insLink.run(parentId, aliId);
  insLink.run(parentId, fatimaId);
}
