import { getDb } from '@/lib/db';
import { err, json, requireAuth } from '@/lib/auth';
import { buildTeacherPayload } from '@/lib/teacherPayload';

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

  const payload = buildTeacherPayload(db, teacherId);
  if (!payload) return err('Teacher record not found.', 404);
  const { teacher } = payload;

  if (action === 'my-leaves') {
    const leaves = payload.myLeaves;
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

  return json({ ok: true, ...payload });
}
