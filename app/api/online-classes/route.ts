import fs from 'node:fs';
import path from 'node:path';
import { getDb, UPLOAD_DIR } from '@/lib/db';
import { err, json, requireAuth, type SessionUser } from '@/lib/auth';
import { todayISO, uid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Db = ReturnType<typeof getDb>;

const MAX_VIDEO_BYTES = 45 * 1024 * 1024;

function teacherClassIds(db: Db, teacherId: number): number[] {
  const a = db.prepare('SELECT id FROM classes WHERE teacher_id = ?').all(teacherId) as { id: number }[];
  const b = db.prepare('SELECT DISTINCT class_id FROM timetable WHERE teacher_id = ?').all(teacherId) as { class_id: number }[];
  return [...new Set([...a.map((r) => r.id), ...b.map((r) => r.class_id)])];
}

function canTeachClass(db: Db, user: SessionUser, classId: number): boolean {
  if (user.role === 'admin') return true;
  if (user.role !== 'teacher') return false;
  return teacherClassIds(db, user.refId || 0).includes(classId);
}

/** Past-date classes read as Ended. */
function effectiveStatus(row: { status: string; class_date: string }): string {
  if (row.status === 'ended') return 'ended';
  if (row.class_date && row.class_date < todayISO()) return 'ended';
  return row.status;
}

function shapeRow(row: Record<string, unknown>) {
  return { ...row, status: effectiveStatus(row as { status: string; class_date: string }) };
}

export async function GET(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher', 'student', 'parent']);
  if (auth instanceof Response) return auth;
  const user: SessionUser = auth;
  const db = getDb();
  const url = new URL(req.url);
  const classIdParam = url.searchParams.get('classId');
  const idParam = url.searchParams.get('id');
  const page = Math.max(1, Number(url.searchParams.get('page') || 1));
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 25)));
  const offset = (page - 1) * limit;

  if (idParam) {
    const row = db
      .prepare(
        `SELECT oc.*, c.name AS class_name, c.section AS class_section FROM online_classes oc
         LEFT JOIN classes c ON c.id = oc.class_id WHERE oc.id = ?`
      )
      .get(Number(idParam)) as Record<string, unknown> | undefined;
    if (!row) return err('Online class not found.', 404);
    return json({ ok: true, onlineClass: shapeRow(row) });
  }

  const where: string[] = [];
  const params: (string | number)[] = [];
  if (classIdParam) {
    where.push('oc.class_id = ?');
    params.push(Number(classIdParam));
  }
  if (user.role === 'teacher') {
    const ids = teacherClassIds(db, user.refId || 0);
    if (ids.length === 0) return json({ ok: true, rows: [], total: 0, page, pages: 0 });
    where.push(`oc.class_id IN (${ids.map(() => '?').join(',')})`);
    params.push(...ids);
  } else if (user.role === 'student') {
    const st = db.prepare('SELECT class_id FROM students WHERE id = ?').get(user.refId || 0) as { class_id: number } | undefined;
    if (!st?.class_id) return json({ ok: true, rows: [], total: 0, page, pages: 0 });
    where.push('oc.class_id = ?');
    params.push(st.class_id);
  } else if (user.role === 'parent') {
    const kids = db.prepare('SELECT student_id FROM parent_children WHERE parent_user_id = ?').all(user.id) as { student_id: number }[];
    const classIds = [
      ...new Set(
        kids.map((k) => (db.prepare('SELECT class_id FROM students WHERE id = ?').get(k.student_id) as { class_id: number } | undefined)?.class_id).filter(
          (v): v is number => !!v
        )
      ),
    ];
    if (classIds.length === 0) return json({ ok: true, rows: [], total: 0, page, pages: 0 });
    where.push(`oc.class_id IN (${classIds.map(() => '?').join(',')})`);
    params.push(...classIds);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = (db.prepare(`SELECT COUNT(*) AS c FROM online_classes oc ${whereSql}`).get(...params) as { c: number }).c;
  const rows = db
    .prepare(
      `SELECT oc.*, c.name AS class_name, c.section AS class_section FROM online_classes oc
       LEFT JOIN classes c ON c.id = oc.class_id
       ${whereSql} ORDER BY oc.class_date DESC, oc.class_time DESC, oc.id DESC LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset) as Record<string, unknown>[];
  return json({ ok: true, rows: rows.map(shapeRow), total, page, pages: Math.ceil(total / limit) });
}

export async function POST(req: Request) {
  const auth = requireAuth(req, ['admin', 'teacher']);
  if (auth instanceof Response) return auth;
  const user: SessionUser = auth;
  const db = getDb();
  const contentType = req.headers.get('content-type') || '';

  // ---- start / end actions ----
  if (contentType.includes('application/json')) {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action || '');
    if (action === 'start' || action === 'end') {
      const id = Number(body.id || 0);
      if (!id) return err('Please provide an online class id.');
      const row = db.prepare('SELECT * FROM online_classes WHERE id = ?').get(id) as
        | { id: number; class_id: number; status: string; class_date: string }
        | undefined;
      if (!row) return err('Online class not found.', 404);
      if (action === 'start') {
        // ONLY the teacher of that class may start a live class.
        if (user.role !== 'teacher' || !teacherClassIds(db, user.refId || 0).includes(row.class_id)) {
          return err('Only the teacher of this class can start the live class.', 403);
        }
        if (effectiveStatus(row) === 'ended') return err('This class has already ended.', 400);
        db.prepare("UPDATE online_classes SET status = 'live', started_by = ?, started_at = ? WHERE id = ?").run(
          user.id,
          new Date().toISOString(),
          id
        );
      } else {
        if (user.role === 'teacher' && !teacherClassIds(db, user.refId || 0).includes(row.class_id))
          return err('You can only end classes for your own classes.', 403);
        db.prepare("UPDATE online_classes SET status = 'ended' WHERE id = ?").run(id);
      }
      const updated = db.prepare('SELECT * FROM online_classes WHERE id = ?').get(id) as Record<string, unknown>;
      return json({ ok: true, onlineClass: shapeRow(updated) });
    }
    // JSON create
    return createOnlineClass(db, user, {
      title: String(body.title || ''),
      classId: Number(body.classId ?? body.class_id ?? 0),
      subject: String(body.subject || ''),
      classDate: String(body.classDate ?? body.class_date ?? ''),
      classTime: String(body.classTime ?? body.class_time ?? ''),
      meetLink: String(body.meetLink ?? body.meet_link ?? ''),
      type: String(body.type || 'live'),
      videoUrl: String(body.videoUrl ?? body.video_url ?? ''),
      videoPath: '',
    });
  }

  // ---- multipart create (video upload) ----
  const form = await req.formData().catch(() => null);
  if (!form) return err('Invalid request.');
  const action = String(form.get('action') || '');
  if (action === 'start' || action === 'end') {
    return err('Start and end actions must be sent as JSON.', 400);
  }
  let videoPath = '';
  let videoUrl = String(form.get('videoUrl') || form.get('video_url') || '');
  const file = form.get('video');
  if (file && typeof file === 'object' && 'arrayBuffer' in file) {
    const f = file as File;
    if (f.size > MAX_VIDEO_BYTES) return err('Video file must be smaller than 45 MB.');
    const ext = path.extname(f.name || '').toLowerCase() || '.mp4';
    const rel = `online/${uid('vid-')}${ext}`;
    const abs = path.join(UPLOAD_DIR, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, Buffer.from(await f.arrayBuffer()));
    videoPath = rel;
    videoUrl = `/api/files/${rel}`;
  }
  return createOnlineClass(db, user, {
    title: String(form.get('title') || ''),
    classId: Number(form.get('classId') || form.get('class_id') || 0),
    subject: String(form.get('subject') || ''),
    classDate: String(form.get('classDate') || form.get('class_date') || ''),
    classTime: String(form.get('classTime') || form.get('class_time') || ''),
    meetLink: String(form.get('meetLink') || form.get('meet_link') || ''),
    type: String(form.get('type') || 'live'),
    videoUrl,
    videoPath,
  });
}

function createOnlineClass(
  db: Db,
  user: SessionUser,
  input: {
    title: string;
    classId: number;
    subject: string;
    classDate: string;
    classTime: string;
    meetLink: string;
    type: string;
    videoUrl: string;
    videoPath: string;
  }
) {
  const title = input.title.trim();
  const type = input.type === 'recorded' ? 'recorded' : 'live';
  if (!title) return err('Please enter a class title.');
  if (!input.classId) return err('Please select a class.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.classDate)) return err('Please provide a valid class date.');
  if (!canTeachClass(db, user, input.classId)) return err('You can only schedule classes for your own classes.', 403);
  if (type === 'live' && !input.meetLink.trim()) return err('Please provide a meeting link for a live class.');
  if (type === 'recorded' && !input.videoUrl.trim() && !input.videoPath) return err('Please provide a video link or upload a recorded video.');

  const ins = db
    .prepare(
      `INSERT INTO online_classes (title, class_id, subject, class_date, class_time, meet_link, type, video_url, video_path, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?)`
    )
    .run(
      title,
      input.classId,
      input.subject,
      input.classDate,
      input.classTime,
      input.meetLink,
      type,
      input.videoUrl,
      input.videoPath,
      user.id
    );
  const id = Number(ins.lastInsertRowid);

  // Auto SMS for live classes (dedupe per class + date + title, per parent phone).
  let alertsQueued = 0;
  if (type === 'live') {
    const settings = db.prepare('SELECT online_class_alert FROM sms_settings WHERE id = 1').get() as
      | { online_class_alert: number }
      | undefined;
    if ((settings?.online_class_alert ?? 1) === 1) {
      const academy = (db.prepare('SELECT academy_name FROM settings WHERE id = 1').get() as { academy_name: string } | undefined)
        ?.academy_name || 'My Academy';
      const cls = db.prepare('SELECT name, section FROM classes WHERE id = ?').get(input.classId) as
        | { name: string; section: string }
        | undefined;
      const classLabel = cls ? `${cls.name}${cls.section ? ` (${cls.section})` : ''}` : '';
      const parents = db
        .prepare("SELECT name, parent_name, parent_phone FROM students WHERE class_id = ? AND status = 'active' AND parent_phone != ''")
        .all(input.classId) as { name: string; parent_name: string; parent_phone: string }[];
      const seenPhones = new Set<string>();
      for (const p of parents) {
        if (seenPhones.has(p.parent_phone)) continue;
        seenPhones.add(p.parent_phone);
        const dup = db
          .prepare("SELECT id FROM sms_logs WHERE type = 'online_class' AND recipient_phone = ? AND message LIKE ?")
          .get(p.parent_phone, `%${title}%${input.classDate}%`) as { id: number } | undefined;
        if (dup) continue;
        const subjectPart = input.subject ? ` (${input.subject})` : '';
        db.prepare(
          "INSERT INTO sms_logs (recipient_name, recipient_phone, message, type, status, related_id) VALUES (?, ?, ?, 'online_class', 'queued', ?)"
        ).run(
          p.parent_name || p.name,
          p.parent_phone,
          `Dear Parent, a live online class "${title}"${subjectPart} for ${classLabel} is scheduled on ${input.classDate}${input.classTime ? ` at ${input.classTime}` : ''}. Join here: ${input.meetLink} — ${academy}`,
          id
        );
        alertsQueued++;
      }
    }
  }
  const row = db.prepare('SELECT * FROM online_classes WHERE id = ?').get(id) as Record<string, unknown>;
  return json({ ok: true, onlineClass: shapeRow(row), alertsQueued });
}

export async function DELETE(req: Request) {
  const auth = requireAuth(req, ['admin']);
  if (auth instanceof Response) return auth;
  const db = getDb();
  const id = Number(new URL(req.url).searchParams.get('id') || 0);
  if (!id) return err('Please provide an online class id.');
  const row = db.prepare('SELECT * FROM online_classes WHERE id = ?').get(id) as { id: number; video_path: string } | undefined;
  if (!row) return err('Online class not found.', 404);
  if (row.video_path) {
    const abs = path.join(UPLOAD_DIR, row.video_path);
    try {
      if (fs.existsSync(abs)) fs.unlinkSync(abs);
    } catch {
      // File already gone — continue with the delete.
    }
  }
  db.prepare('DELETE FROM online_classes WHERE id = ?').run(id);
  return json({ ok: true, deleted: true });
}
