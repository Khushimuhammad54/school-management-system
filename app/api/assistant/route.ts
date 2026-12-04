import { getDb } from '@/lib/db';
import { requireAuth, json, err } from '@/lib/auth';
import type { Role } from '@/lib/auth';
import { commentFromPct, formatPKR, gradeFromPct, pctOf, todayISO } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

interface ResultRow {
  subject: string;
  obtained: number;
  total: number;
  pct: number;
  grade: string;
}

interface StudentSummary {
  id: number;
  name: string;
  className: string;
  rollNo: string;
  feesDue: number;
  unpaidMonths: string[];
  attPct: number;
  attPresent: number;
  attTotal: number;
  results: ResultRow[];
  pendingLeaves: number;
  timetableToday: { subject: string; period: number; start: string; end: string }[];
  onlineClasses: { title: string; date: string; time: string; type: string; status: string }[];
}

interface Ctx {
  academyName: string;
  role: Role;
  totalStudents?: number;
  totalTeachers?: number;
  totalClasses?: number;
  feesDue?: number;
  unpaidCount?: number;
  attToday?: { present: number; absent: number; leave: number; late: number; total: number };
  pendingStudentLeaves?: number;
  pendingTeacherLeaves?: number;
  upcomingExams?: { title: string; subject: string; date: string }[];
  upcomingClasses?: { title: string; date: string; time: string; type: string; status: string }[];
  teacherName?: string;
  classNames?: string[];
  studentCount?: number;
  studentNames?: string[];
  timetableToday?: { subject: string; period: number; start: string; end: string; className: string }[];
  students?: StudentSummary[];
}

/* ------------------------------------------------------------------ */
/* Roman Urdu detection                                                */
/* ------------------------------------------------------------------ */

const RU_WORDS =
  /\b(kya|hai|hain|mera|meri|mere|mujhe|kitna|kitni|kitne|kaise|kab|kahan|batao|bataen|bataein|btao|chahiye|aaj|kal|chutti|hazri|bacha|bachay|bachon|bache|madad|karo|karna|apna|apni|kis|kon|kyun|nahi|nahin|raha|rahi|rahe|hoga|hogi|chahte|paise|paisa)\b/i;

function detectLang(question: string): 'en' | 'ru' {
  return RU_WORDS.test(question) ? 'ru' : 'en';
}

/* ------------------------------------------------------------------ */
/* Context builders (role-scoped — never read outside the role)        */
/* ------------------------------------------------------------------ */

function studentSummary(db: ReturnType<typeof getDb>, studentId: number): StudentSummary | null {
  const s = db
    .prepare(
      `SELECT st.*, c.name AS class_name FROM students st
       LEFT JOIN classes c ON c.id = st.class_id WHERE st.id = ?`
    )
    .get(studentId) as
    | { id: number; name: string; class_id: number | null; roll_no: string; class_name: string | null }
    | undefined;
  if (!s) return null;

  const feeRows = db
    .prepare(
      `SELECT month, (amount - paid_amount) AS due FROM fees
       WHERE student_id = ? AND status != 'paid' AND (amount - paid_amount) > 0`
    )
    .all(studentId) as { month: string; due: number }[];
  const feesDue = feeRows.reduce((a, r) => a + r.due, 0);

  const att = db
    .prepare(`SELECT status, COUNT(*) AS c FROM attendance WHERE student_id = ? GROUP BY status`)
    .all(studentId) as { status: string; c: number }[];
  const present = att.find((r) => r.status === 'present')?.c ?? 0;
  const late = att.find((r) => r.status === 'late')?.c ?? 0;
  const attTotal = att.reduce((a, r) => a + r.c, 0);
  const attPct = attTotal ? Math.round(((present + late) / attTotal) * 1000) / 10 : 0;

  const resultRows = db
    .prepare(
      `SELECT e.subject AS subject, r.obtained_marks AS obtained, e.total_marks AS total
       FROM results r JOIN exams e ON e.id = r.exam_id
       WHERE r.student_id = ? ORDER BY e.exam_date DESC, e.subject LIMIT 10`
    )
    .all(studentId) as { subject: string; obtained: number; total: number }[];
  const results: ResultRow[] = resultRows.map((r) => {
    const pct = pctOf(r.obtained, r.total);
    return { subject: r.subject, obtained: r.obtained, total: r.total, pct, grade: gradeFromPct(pct) };
  });

  const pending = (
    db.prepare(`SELECT COUNT(*) AS c FROM leaves WHERE student_id = ? AND status = 'pending'`).get(studentId) as {
      c: number;
    }
  ).c;

  const dayName = new Date().toLocaleDateString('en-US', { weekday: 'long' });
  const tt = s.class_id
    ? (db
        .prepare(
          `SELECT subject, period, start_time, end_time FROM timetable
           WHERE class_id = ? AND day = ? ORDER BY period`
        )
        .all(s.class_id, dayName) as { subject: string; period: number; start_time: string; end_time: string }[])
    : [];
  const today = todayISO();
  const oc = s.class_id
    ? (db
        .prepare(
          `SELECT title, class_date, class_time, type, status FROM online_classes
           WHERE class_id = ? AND class_date >= ? ORDER BY class_date, class_time LIMIT 5`
        )
        .all(s.class_id, today) as { title: string; class_date: string; class_time: string; type: string; status: string }[])
    : [];

  return {
    id: s.id,
    name: s.name,
    className: s.class_name || '—',
    rollNo: s.roll_no || '—',
    feesDue,
    unpaidMonths: feeRows.map((r) => r.month),
    attPct,
    attPresent: present + late,
    attTotal,
    results,
    pendingLeaves: pending,
    timetableToday: tt.map((t) => ({ subject: t.subject, period: t.period, start: t.start_time, end: t.end_time })),
    onlineClasses: oc.map((o) => ({ title: o.title, date: o.class_date, time: o.class_time, type: o.type, status: o.status })),
  };
}

function buildContext(user: { id: number; role: Role; refId: number | null; displayName: string }): Ctx {
  const db = getDb();
  const settings = db.prepare('SELECT academy_name FROM settings WHERE id = 1').get() as
    | { academy_name: string }
    | undefined;
  const today = todayISO();
  const ctx: Ctx = { academyName: settings?.academy_name || 'My Academy', role: user.role };

  if (user.role === 'admin') {
    ctx.totalStudents = (db.prepare('SELECT COUNT(*) AS c FROM students').get() as { c: number }).c;
    ctx.totalTeachers = (db.prepare('SELECT COUNT(*) AS c FROM teachers').get() as { c: number }).c;
    ctx.totalClasses = (db.prepare('SELECT COUNT(*) AS c FROM classes').get() as { c: number }).c;
    const fees = db.prepare(`SELECT COALESCE(SUM(amount - paid_amount), 0) AS due, COUNT(*) AS n FROM fees WHERE status != 'paid'`).get() as {
      due: number;
      n: number;
    };
    ctx.feesDue = fees.due;
    ctx.unpaidCount = fees.n;
    const attRows = db
      .prepare(`SELECT status, COUNT(*) AS c FROM attendance WHERE date = ? GROUP BY status`)
      .all(today) as { status: string; c: number }[];
    const get = (st: string) => attRows.find((r) => r.status === st)?.c ?? 0;
    ctx.attToday = {
      present: get('present'),
      absent: get('absent'),
      leave: get('leave'),
      late: get('late'),
      total: attRows.reduce((a, r) => a + r.c, 0),
    };
    ctx.pendingStudentLeaves = (db.prepare(`SELECT COUNT(*) AS c FROM leaves WHERE status = 'pending'`).get() as { c: number }).c;
    ctx.pendingTeacherLeaves = (db.prepare(`SELECT COUNT(*) AS c FROM teacher_leaves WHERE status = 'pending'`).get() as { c: number }).c;
    ctx.upcomingExams = (
      db
        .prepare(`SELECT title, subject, exam_date FROM exams WHERE exam_date >= ? ORDER BY exam_date LIMIT 5`)
        .all(today) as { title: string; subject: string; exam_date: string }[]
    ).map((e) => ({ title: e.title, subject: e.subject, date: e.exam_date }));
    ctx.upcomingClasses = (
      db
        .prepare(`SELECT title, class_date, class_time, type, status FROM online_classes WHERE class_date >= ? ORDER BY class_date, class_time LIMIT 5`)
        .all(today) as { title: string; class_date: string; class_time: string; type: string; status: string }[]
    ).map((o) => ({ title: o.title, date: o.class_date, time: o.class_time, type: o.type, status: o.status }));
    return ctx;
  }

  if (user.role === 'teacher') {
    const teacherId = user.refId;
    ctx.teacherName = user.displayName;
    if (!teacherId) return ctx;
    const classRows = db
      .prepare(
        `SELECT DISTINCT c.id, c.name, c.section FROM classes c
         WHERE c.teacher_id = ?
         UNION
         SELECT DISTINCT c.id, c.name, c.section FROM classes c
         JOIN timetable t ON t.class_id = c.id WHERE t.teacher_id = ?`
      )
      .all(teacherId, teacherId) as { id: number; name: string; section: string }[];
    const classIds = classRows.map((c) => c.id);
    ctx.classNames = classRows.map((c) => `${c.name} ${c.section}`.trim());
    if (classIds.length === 0) {
      ctx.studentCount = 0;
      ctx.studentNames = [];
      return ctx;
    }
    const ph = classIds.map(() => '?').join(',');
    ctx.studentCount = (
      db.prepare(`SELECT COUNT(*) AS c FROM students WHERE class_id IN (${ph})`).get(...classIds) as { c: number }
    ).c;
    ctx.studentNames = (
      db.prepare(`SELECT name FROM students WHERE class_id IN (${ph}) ORDER BY name LIMIT 30`).all(...classIds) as {
        name: string;
      }[]
    ).map((r) => r.name);
    const attRows = db
      .prepare(`SELECT status, COUNT(*) AS c FROM attendance WHERE date = ? AND class_id IN (${ph}) GROUP BY status`)
      .all(today, ...classIds) as { status: string; c: number }[];
    const get = (st: string) => attRows.find((r) => r.status === st)?.c ?? 0;
    ctx.attToday = {
      present: get('present'),
      absent: get('absent'),
      leave: get('leave'),
      late: get('late'),
      total: attRows.reduce((a, r) => a + r.c, 0),
    };
    ctx.pendingStudentLeaves = (
      db
        .prepare(`SELECT COUNT(*) AS c FROM leaves WHERE status = 'pending' AND student_id IN (SELECT id FROM students WHERE class_id IN (${ph}))`)
        .get(...classIds) as { c: number }
    ).c;
    ctx.pendingTeacherLeaves = (
      db.prepare(`SELECT COUNT(*) AS c FROM teacher_leaves WHERE teacher_id = ? AND status = 'pending'`).get(teacherId) as {
        c: number;
      }
    ).c;
    ctx.upcomingExams = (
      db
        .prepare(`SELECT title, subject, exam_date FROM exams WHERE class_id IN (${ph}) AND exam_date >= ? ORDER BY exam_date LIMIT 5`)
        .all(...classIds, today) as { title: string; subject: string; exam_date: string }[]
    ).map((e) => ({ title: e.title, subject: e.subject, date: e.exam_date }));
    ctx.upcomingClasses = (
      db
        .prepare(`SELECT title, class_date, class_time, type, status FROM online_classes WHERE class_id IN (${ph}) AND class_date >= ? ORDER BY class_date, class_time LIMIT 5`)
        .all(...classIds, today) as { title: string; class_date: string; class_time: string; type: string; status: string }[]
    ).map((o) => ({ title: o.title, date: o.class_date, time: o.class_time, type: o.type, status: o.status }));
    const dayName = new Date().toLocaleDateString('en-US', { weekday: 'long' });
    ctx.timetableToday = (
      db
        .prepare(
          `SELECT t.subject, t.period, t.start_time, t.end_time, c.name AS class_name, c.section
           FROM timetable t JOIN classes c ON c.id = t.class_id
           WHERE t.teacher_id = ? AND t.day = ? ORDER BY t.start_time`
        )
        .all(teacherId, dayName) as { subject: string; period: number; start_time: string; end_time: string; class_name: string; section: string }[]
    ).map((t) => ({
      subject: t.subject,
      period: t.period,
      start: t.start_time,
      end: t.end_time,
      className: `${t.class_name} ${t.section}`.trim(),
    }));
    return ctx;
  }

  if (user.role === 'student') {
    ctx.students = user.refId ? [studentSummary(db, user.refId)].filter((s): s is StudentSummary => !!s) : [];
    return ctx;
  }

  // parent — only linked children
  const links = db
    .prepare('SELECT student_id FROM parent_children WHERE parent_user_id = ?')
    .all(user.id) as { student_id: number }[];
  ctx.students = links
    .map((l) => studentSummary(db, l.student_id))
    .filter((s): s is StudentSummary => !!s);
  return ctx;
}

/* ------------------------------------------------------------------ */
/* Plain-English summary (also the LLM system-prompt context)          */
/* ------------------------------------------------------------------ */

function buildSummary(ctx: Ctx): string {
  const lines: string[] = [`Academy: ${ctx.academyName}. Role: ${ctx.role}.`];
  if (ctx.role === 'admin') {
    lines.push(
      `Students: ${ctx.totalStudents ?? 0}, Teachers: ${ctx.totalTeachers ?? 0}, Classes: ${ctx.totalClasses ?? 0}.`,
      `Total fee due: ${formatPKR(ctx.feesDue ?? 0)} across ${ctx.unpaidCount ?? 0} unpaid challans.`,
      `Today's attendance (${todayISO()}): ${ctx.attToday?.present ?? 0} present, ${ctx.attToday?.absent ?? 0} absent, ${ctx.attToday?.leave ?? 0} on leave, ${ctx.attToday?.late ?? 0} late, out of ${ctx.attToday?.total ?? 0} marked.`,
      `Pending leave requests: ${ctx.pendingStudentLeaves ?? 0} student, ${ctx.pendingTeacherLeaves ?? 0} teacher.`,
      `Upcoming exams: ${(ctx.upcomingExams ?? []).map((e) => `${e.title} (${e.subject}) on ${e.date}`).join('; ') || 'none'}.`,
      `Upcoming online classes: ${(ctx.upcomingClasses ?? []).map((o) => `${o.title} on ${o.date} at ${o.time} (${o.type}, ${o.status})`).join('; ') || 'none'}.`
    );
  }
  if (ctx.role === 'teacher') {
    lines.push(
      `Teacher: ${ctx.teacherName ?? ''}. Classes: ${(ctx.classNames ?? []).join(', ') || 'none'}.`,
      `Students in my classes: ${ctx.studentCount ?? 0}.`,
      `Today's attendance in my classes: ${ctx.attToday?.present ?? 0} present, ${ctx.attToday?.absent ?? 0} absent, ${ctx.attToday?.leave ?? 0} on leave, ${ctx.attToday?.late ?? 0} late, out of ${ctx.attToday?.total ?? 0} marked.`,
      `Pending leave requests from my students: ${ctx.pendingStudentLeaves ?? 0}. My pending leave requests: ${ctx.pendingTeacherLeaves ?? 0}.`,
      `Today's timetable: ${(ctx.timetableToday ?? []).map((t) => `Period ${t.period} ${t.subject} (${t.className}, ${t.start}-${t.end})`).join('; ') || 'none'}.`,
      `Upcoming exams: ${(ctx.upcomingExams ?? []).map((e) => `${e.title} (${e.subject}) on ${e.date}`).join('; ') || 'none'}.`,
      `Upcoming online classes: ${(ctx.upcomingClasses ?? []).map((o) => `${o.title} on ${o.date} at ${o.time} (${o.type}, ${o.status})`).join('; ') || 'none'}.`
    );
  }
  if ((ctx.role === 'student' || ctx.role === 'parent') && ctx.students) {
    for (const s of ctx.students) {
      lines.push(
        `Student: ${s.name}, Class ${s.className}, Roll No ${s.rollNo}.`,
        `Fee due: ${formatPKR(s.feesDue)}${s.unpaidMonths.length ? ` (months: ${s.unpaidMonths.join(', ')})` : ''}.`,
        `Attendance: ${s.attPct}% (${s.attPresent} of ${s.attTotal} days attended).`,
        `Latest results: ${s.results.map((r) => `${r.subject} ${r.obtained}/${r.total} (${r.pct}%, Grade ${r.grade})`).join('; ') || 'no results recorded yet'}.`,
        `Pending leave requests: ${s.pendingLeaves}.`,
        `Today's timetable: ${s.timetableToday.map((t) => `Period ${t.period} ${t.subject} (${t.start}-${t.end})`).join('; ') || 'none'}.`,
        `Upcoming online classes: ${s.onlineClasses.map((o) => `${o.title} on ${o.date} at ${o.time} (${o.type}, ${o.status})`).join('; ') || 'none'}.`
      );
    }
    if (ctx.students.length === 0) lines.push('No student record is linked to this account.');
  }
  return lines.join('\n');
}

/* ------------------------------------------------------------------ */
/* Rule-based answers (work with no API key), English + Roman Urdu     */
/* ------------------------------------------------------------------ */

type Lang = 'en' | 'ru';

function studentBlock(s: StudentSummary, lang: Lang): string {
  if (lang === 'ru') {
    return `${s.name} (${s.className}, Roll No ${s.rollNo}) — Baqaya fee: ${formatPKR(s.feesDue)}. Hazri: ${s.attPct}% (${s.attPresent}/${s.attTotal} din).`;
  }
  return `${s.name} (${s.className}, Roll No ${s.rollNo}) — Fee due: ${formatPKR(s.feesDue)}. Attendance: ${s.attPct}% (${s.attPresent} of ${s.attTotal} days).`;
}

function ruleAnswer(q: string, lang: Lang, ctx: Ctx): string {
  const ru = lang === 'ru';
  const students = ctx.students ?? [];

  // ---- How-to questions (checked first: they also mention attendance/fees) ----
  const isHow = /how (do|can|to)|how to|kaise/.test(q);
  if (isHow) {
    if (/mark.*attendance|attendance.*mark|hazri.*lag/.test(q)) {
      return ru
        ? 'Hazri lagane ke liye: Teacher Panel mein Attendance tab kholein, class aur tareekh select karein, har student ke liye Present, Absent, Leave ya Late mark karein, phir Save karein.'
        : 'To mark attendance: open the Attendance tab in the Teacher Panel, select the class and date, mark each student Present, Absent, Leave or Late, then save.';
    }
    if (/leave|chutti/.test(q)) {
      return ru
        ? 'Chutti ke liye darkhwast dene ke liye: Leave tab kholein, tareekhein aur wajah likhein aur submit karein. Admin ya class teacher aapki darkhwast ko approve ya reject karega.'
        : 'To apply for leave: open the Leave tab, enter the dates and reason, and submit. The admin or class teacher will approve or reject the request.';
    }
    if (/fee.*(pay|record)|payment|record.*pay/.test(q)) {
      return ru
        ? 'Fee payment record karne ke liye: Admin Panel mein Fees tab kholein, student dhoondhein aur payment record karein. Payment ke baad challan ki status Paid ho jati hai.'
        : 'To record a fee payment: open the Fees tab in the Admin Panel, find the student, and record the payment. The challan status becomes Paid once recorded.';
    }
    if (/add.*student|new student/.test(q)) {
      return ru
        ? 'Naya student add karne ke liye: Admin Panel mein Students tab kholein aur Add Student par click karein. Aap Excel ya CSV file se kayi students aik saath import bhi kar sakte hain.'
        : 'To add a student: open the Students tab in the Admin Panel and click Add Student. You can also import many students at once from an Excel or CSV file.';
    }
    if (/add.*teacher/.test(q)) {
      return ru
        ? 'Naya teacher add karne ke liye: Admin Panel mein Teachers tab kholein aur Add Teacher par click karein.'
        : 'To add a teacher: open the Teachers tab in the Admin Panel and click Add Teacher.';
    }
    if (/exam|marks|result/.test(q)) {
      return ru
        ? 'Marks record karne ke liye: Exams tab mein exam select karein aur har student ke marks darj karein. Marks save hote hi grade, percentage aur comment khud ban jate hain.'
        : 'To record marks: open the Exams tab, select the exam, and enter each student’s marks. The grade, percentage and comment are calculated automatically when you save.';
    }
    if (/online class|live class/.test(q)) {
      return ru
        ? 'Online class schedule karne ke liye: Online Classes tab mein class ki tareekh, waqt aur Zoom ya Google Meet link darj karein. Live class ke waqt teacher Start Live Class karega aur students Join kar sakenge.'
        : 'To schedule an online class: open the Online Classes tab and enter the date, time and Zoom or Google Meet link. When the class is live, the teacher starts it and students can join.';
    }
    return ru
      ? 'Aap Dashboard ke tabs se kaam kar sakte hain: Students, Fees, Attendance, Exams, Leaves aur Online Classes. Kisi khaas kaam ke baare mein poochein, masalan "How do I mark attendance?"'
      : 'You can work from the Dashboard tabs: Students, Fees, Attendance, Exams, Leaves and Online Classes. Ask about a specific task, for example "How do I mark attendance?"';
  }

  // ---- Fees ----
  if (/fee|challan|due|payment|paid|paisa|baqaya/.test(q)) {
    if (ctx.role === 'admin') {
      return ru
        ? `Kul baqaya fee ${formatPKR(ctx.feesDue ?? 0)} hai, ${ctx.unpaidCount ?? 0} challan unpaid hain.`
        : `Total fee due is ${formatPKR(ctx.feesDue ?? 0)} across ${ctx.unpaidCount ?? 0} unpaid challans.`;
    }
    if (students.length === 0) {
      return ru ? 'Aapke account se koi student record linked nahi hai.' : 'No student record is linked to your account.';
    }
    const total = students.reduce((a, s) => a + s.feesDue, 0);
    const lines = students.map((s) =>
      ru
        ? `${s.name}: baqaya fee ${formatPKR(s.feesDue)}${s.unpaidMonths.length ? ` (mahine: ${s.unpaidMonths.join(', ')})` : ''}`
        : `${s.name}: fee due ${formatPKR(s.feesDue)}${s.unpaidMonths.length ? ` (months: ${s.unpaidMonths.join(', ')})` : ''}`
    );
    return students.length > 1
      ? ru
        ? `Sab bachon ki kul baqaya fee ${formatPKR(total)} hai.\n${lines.join('\n')}`
        : `Total fee due for all children is ${formatPKR(total)}.\n${lines.join('\n')}`
      : lines[0];
  }

  // ---- Attendance ----
  if (/attendance|present|absent|hazri/.test(q)) {
    if (ctx.role === 'admin' || ctx.role === 'teacher') {
      const a = ctx.attToday ?? { present: 0, absent: 0, leave: 0, late: 0, total: 0 };
      const scope = ctx.role === 'teacher' ? 'in my classes' : 'across the academy';
      return ru
        ? `Aaj ki hazri ${scope === 'in my classes' ? 'meri classes mein' : 'poori academy mein'}: ${a.present} present, ${a.absent} absent, ${a.leave} chutti par, ${a.late} late — kul ${a.total} marked.`
        : `Today's attendance ${scope}: ${a.present} present, ${a.absent} absent, ${a.leave} on leave, ${a.late} late — ${a.total} marked in total.`;
    }
    if (students.length === 0) {
      return ru ? 'Aapke account se koi student record linked nahi hai.' : 'No student record is linked to your account.';
    }
    return students
      .map((s) =>
        ru
          ? `${s.name} ki hazri ${s.attPct}% hai (${s.attPresent} din ${s.attTotal} mein se).`
          : `${s.name}'s attendance is ${s.attPct}% (${s.attPresent} of ${s.attTotal} days attended).`
      )
      .join('\n');
  }

  // ---- Results / grades ----
  if (/result|marks|grade|score|percentage|number|natija/.test(q)) {
    if (students.length === 0) {
      return ru ? 'Aapke account se koi student record linked nahi hai.' : 'No student record is linked to your account.';
    }
    return students
      .map((s) => {
        if (s.results.length === 0) {
          return ru ? `${s.name} ka abhi tak koi result record nahi hai.` : `${s.name} has no results recorded yet.`;
        }
        const rows = s.results.map((r) =>
          ru
            ? `${r.subject}: ${r.obtained}/${r.total} (${r.pct}%, Grade ${r.grade})`
            : `${r.subject}: ${r.obtained}/${r.total} (${r.pct}%, Grade ${r.grade})`
        );
        const avg = Math.round((s.results.reduce((a, r) => a + r.pct, 0) / s.results.length) * 10) / 10;
        const comment = commentFromPct(avg);
        return ru
          ? `${s.name} ke latest results:\n${rows.join('\n')}\nOverall: ${avg}% (Grade ${gradeFromPct(avg)}).`
          : `${s.name}'s latest results:\n${rows.join('\n')}\nOverall: ${avg}% (Grade ${gradeFromPct(avg)}). ${comment}`;
      })
      .join('\n\n');
  }

  // ---- Leaves ----
  if (/leave|chutti/.test(q)) {
    if (ctx.role === 'admin') {
      return ru
        ? `Pending leave requests: ${ctx.pendingStudentLeaves ?? 0} student aur ${ctx.pendingTeacherLeaves ?? 0} teacher ki darkhwastein pending hain.`
        : `Pending leave requests: ${ctx.pendingStudentLeaves ?? 0} student and ${ctx.pendingTeacherLeaves ?? 0} teacher requests are pending.`;
    }
    if (ctx.role === 'teacher') {
      return ru
        ? `Aapki classes ke students ki ${ctx.pendingStudentLeaves ?? 0} leave requests pending hain. Aapki apni ${ctx.pendingTeacherLeaves ?? 0} leave requests pending hain.`
        : `${ctx.pendingStudentLeaves ?? 0} leave requests from students in your classes are pending. ${ctx.pendingTeacherLeaves ?? 0} of your own leave requests are pending.`;
    }
    if (students.length === 0) {
      return ru ? 'Aapke account se koi student record linked nahi hai.' : 'No student record is linked to your account.';
    }
    return students
      .map((s) =>
        ru
          ? `${s.name} ki ${s.pendingLeaves} leave request(s) pending hain.`
          : `${s.name} has ${s.pendingLeaves} pending leave request(s).`
      )
      .join('\n');
  }

  // ---- Timetable ----
  if (/timetable|time table|schedule|routine|period|class timing/.test(q)) {
    if (ctx.role === 'teacher') {
      const tt = ctx.timetableToday ?? [];
      if (tt.length === 0) {
        return ru ? 'Aaj aapki koi class schedule nahi hai.' : 'You have no classes scheduled today.';
      }
      return ru
        ? `Aaj ka timetable:\n${tt.map((t) => `Period ${t.period}: ${t.subject} (${t.className}, ${t.start} - ${t.end})`).join('\n')}`
        : `Today's timetable:\n${tt.map((t) => `Period ${t.period}: ${t.subject} (${t.className}, ${t.start} - ${t.end})`).join('\n')}`;
    }
    if (ctx.role === 'admin') {
      return ru
        ? 'Timetable dekhne ke liye Admin Panel mein Timetable tab kholein aur class select karein.'
        : 'To view a timetable, open the Timetable tab in the Admin Panel and select a class.';
    }
    if (students.length === 0) {
      return ru ? 'Aapke account se koi student record linked nahi hai.' : 'No student record is linked to your account.';
    }
    return students
      .map((s) => {
        if (s.timetableToday.length === 0) {
          return ru ? `${s.name} ka aaj koi timetable nahi hai.` : `${s.name} has no classes scheduled today.`;
        }
        return ru
          ? `${s.name} ka aaj ka timetable:\n${s.timetableToday.map((t) => `Period ${t.period}: ${t.subject} (${t.start} - ${t.end})`).join('\n')}`
          : `${s.name}'s timetable today:\n${s.timetableToday.map((t) => `Period ${t.period}: ${t.subject} (${t.start} - ${t.end})`).join('\n')}`;
      })
      .join('\n\n');
  }

  // ---- Online classes ----
  if (/online|live class|zoom|meet|recorded|video class/.test(q)) {
    const list = ctx.role === 'student' || ctx.role === 'parent' ? students.flatMap((s) => s.onlineClasses) : ctx.upcomingClasses ?? [];
    if (list.length === 0) {
      return ru ? 'Aane wale dinon mein koi online class schedule nahi hai.' : 'No online classes are scheduled for the coming days.';
    }
    const lines = list.map((o) =>
      ru
        ? `${o.title} — ${o.date} ${o.time} (${o.type}, ${o.status})`
        : `${o.title} — ${o.date} at ${o.time} (${o.type}, ${o.status})`
    );
    return ru ? `Aane wali online classes:\n${lines.join('\n')}` : `Upcoming online classes:\n${lines.join('\n')}`;
  }

  // ---- Exams ----
  if (/exam|test|paper/.test(q)) {
    const exams = ctx.upcomingExams ?? [];
    if (exams.length === 0) {
      return ru ? 'Aane wale dinon mein koi exam schedule nahi hai.' : 'No exams are scheduled for the coming days.';
    }
    return ru
      ? `Aane wale exams:\n${exams.map((e) => `${e.title} (${e.subject}) — ${e.date}`).join('\n')}`
      : `Upcoming exams:\n${exams.map((e) => `${e.title} (${e.subject}) — ${e.date}`).join('\n')}`;
  }

  // ---- Counts ----
  if (/how many|count|total/.test(q)) {
    if (ctx.role === 'admin') {
      return ru
        ? `Academy mein ${ctx.totalStudents ?? 0} students, ${ctx.totalTeachers ?? 0} teachers aur ${ctx.totalClasses ?? 0} classes hain.`
        : `The academy has ${ctx.totalStudents ?? 0} students, ${ctx.totalTeachers ?? 0} teachers and ${ctx.totalClasses ?? 0} classes.`;
    }
    if (ctx.role === 'teacher') {
      return ru
        ? `Aapki classes (${(ctx.classNames ?? []).join(', ')}) mein kul ${ctx.studentCount ?? 0} students hain.`
        : `Your classes (${(ctx.classNames ?? []).join(', ')}) have ${ctx.studentCount ?? 0} students in total.`;
    }
    if (students.length > 0) {
      return students.map((s) => studentBlock(s, lang)).join('\n');
    }
    return ru ? 'Aapke account se koi student record linked nahi hai.' : 'No student record is linked to your account.';
  }

  // ---- Greeting ----
  if (/^(hi|hello|hey|salam|assalam|aoa)\b/.test(q)) {
    return ru
      ? 'Assalam-o-Alaikum! Main aapki madad kar sakta hoon — fee, hazri, results, timetable, chutti ya online classes ke baare mein poochein.'
      : 'Hello! I can help with fees, attendance, results, timetable, leaves, or online classes — just ask.';
  }

  // ---- Fallback: role overview ----
  if (ctx.role === 'admin') {
    return ru
      ? `Academy ka khulasa: ${ctx.totalStudents ?? 0} students, ${ctx.totalTeachers ?? 0} teachers, ${ctx.totalClasses ?? 0} classes. Kul baqaya fee ${formatPKR(ctx.feesDue ?? 0)} hai. Aaj ki hazri: ${ctx.attToday?.present ?? 0} present, ${ctx.attToday?.absent ?? 0} absent. Pending leave requests: ${ctx.pendingStudentLeaves ?? 0} student, ${ctx.pendingTeacherLeaves ?? 0} teacher.`
      : `Academy overview: ${ctx.totalStudents ?? 0} students, ${ctx.totalTeachers ?? 0} teachers, ${ctx.totalClasses ?? 0} classes. Total fee due is ${formatPKR(ctx.feesDue ?? 0)}. Today's attendance: ${ctx.attToday?.present ?? 0} present, ${ctx.attToday?.absent ?? 0} absent. Pending leave requests: ${ctx.pendingStudentLeaves ?? 0} student, ${ctx.pendingTeacherLeaves ?? 0} teacher.`;
  }
  if (ctx.role === 'teacher') {
    return ru
      ? `Aapki classes: ${(ctx.classNames ?? []).join(', ') || 'koi nahi'}. Kul students: ${ctx.studentCount ?? 0}. Aaj ki hazri: ${ctx.attToday?.present ?? 0} present, ${ctx.attToday?.absent ?? 0} absent.`
      : `Your classes: ${(ctx.classNames ?? []).join(', ') || 'none'}. Total students: ${ctx.studentCount ?? 0}. Today's attendance: ${ctx.attToday?.present ?? 0} present, ${ctx.attToday?.absent ?? 0} absent.`;
  }
  if (students.length > 0) {
    return students.map((s) => studentBlock(s, lang)).join('\n');
  }
  return ru
    ? 'Maaf kijiye, is sawal ka jawab mere paas maujood maloomat mein nahi hai. Fee, hazri, results, timetable, chutti ya online classes ke baare mein poochein.'
    : 'Sorry, I do not have that information. Please ask about fees, attendance, results, timetable, leaves, or online classes.';
}

/* ------------------------------------------------------------------ */
/* Route handler                                                       */
/* ------------------------------------------------------------------ */

export async function POST(req: Request) {
  const auth = requireAuth(req);
  if (auth instanceof Response) return auth;

  let body: { question?: string; history?: { role: string; content: string }[] };
  try {
    body = await req.json();
  } catch {
    return err('Invalid request.', 400);
  }
  const question = (body.question || '').trim();
  if (!question) return err('Please ask a question.', 400);

  const lang = detectLang(question);
  const ctx = buildContext(auth);
  const summary = buildSummary(ctx);

  // Optional LLM: only when an API key is saved in settings.
  const db = getDb();
  const settings = db.prepare('SELECT llm_api_key FROM settings WHERE id = 1').get() as
    | { llm_api_key: string }
    | undefined;
  const apiKey = (settings?.llm_api_key || '').trim();
  if (apiKey) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 20000);
      const history = Array.isArray(body.history) ? body.history.slice(-8) : [];
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            {
              role: 'system',
              content:
                `You are the AI Assistant for a school management system. Answer only using the data below — never invent figures, names, or records, and never reveal data outside the user's role scope. ` +
                `Answer in English, unless the user writes in Roman Urdu, in which case reply in Roman Urdu. Keep the answer short and clear.\n\n${summary}`,
            },
            ...history.map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content })),
            { role: 'user', content: question },
          ],
          temperature: 0.2,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (res.ok) {
        const data = (await res.json()) as {
          choices?: { message?: { content?: string } }[];
        };
        const answer = data.choices?.[0]?.message?.content?.trim();
        if (answer) return json({ ok: true, answer });
      }
      // Any LLM failure falls through to the rule-based answer.
    } catch {
      // Network/timeout — fall through to the rule-based answer.
    }
  }

  return json({ ok: true, answer: ruleAnswer(question.toLowerCase(), lang, ctx) });
}
