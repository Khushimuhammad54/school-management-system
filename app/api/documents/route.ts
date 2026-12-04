import fs from 'node:fs';
import path from 'node:path';
import { getDb, UPLOAD_DIR } from '@/lib/db';
import { requireAuth, json, err, type SessionUser } from '@/lib/auth';
import { uid } from '@/lib/utils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CHECKLISTS: Record<string, string[]> = {
  student: [
    'B-Form/CNIC',
    'Birth Certificate',
    'Admission Form',
    'Previous School Certificate / Last Result Card',
    'Passport Photo',
  ],
  teacher: ['CNIC', 'CV/Resume', 'Degree Certificate', 'Experience Letter', 'Passport Photo'],
  admin: ['CNIC', 'Appointment/Ownership Document', 'Academy Registration Certificate', 'Passport Photo'],
};

const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const MAX_SIZE = 8 * 1024 * 1024; // 8MB

type OwnerType = 'student' | 'teacher' | 'admin';

function isOwnerType(v: string): v is OwnerType {
  return v === 'student' || v === 'teacher' || v === 'admin';
}

/** May this user access (view/upload/delete) documents of this owner? */
function canAccess(db: ReturnType<typeof getDb>, user: SessionUser, ownerType: OwnerType, ownerId: number): boolean {
  if (user.role === 'admin') return true;
  if (user.role === 'teacher') return ownerType === 'teacher' && user.refId === ownerId;
  if (user.role === 'student') return ownerType === 'student' && user.refId === ownerId;
  if (user.role === 'parent') {
    if (ownerType !== 'student') return false;
    const link = db
      .prepare('SELECT id FROM parent_children WHERE parent_user_id = ? AND student_id = ?')
      .get(user.id, ownerId);
    return !!link;
  }
  return false;
}

export async function GET(req: Request) {
  const auth = requireAuth(req);
  if (auth instanceof Response) return auth;
  const u = new URL(req.url);
  const ownerType = u.searchParams.get('ownerType') || '';
  const ownerId = Number(u.searchParams.get('ownerId'));
  if (!isOwnerType(ownerType) || !ownerId) {
    return err('ownerType and ownerId are required.', 400);
  }
  const db = getDb();
  if (!canAccess(db, auth, ownerType, ownerId)) {
    return err('You do not have access to these documents.', 403);
  }
  const documents = db
    .prepare('SELECT * FROM documents WHERE owner_type = ? AND owner_id = ? ORDER BY uploaded_at DESC, id DESC')
    .all(ownerType, ownerId);
  const present = new Set((documents as { doc_type: string }[]).map((d) => d.doc_type));
  const checklist = (CHECKLISTS[ownerType] || []).map((type) => ({ type, present: present.has(type) }));
  return json({ ok: true, documents, checklist });
}

export async function POST(req: Request) {
  const auth = requireAuth(req);
  if (auth instanceof Response) return auth;
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return err('Invalid form data.', 400);
  }
  const ownerType = String(form.get('ownerType') || '');
  const ownerId = Number(form.get('ownerId'));
  const docType = String(form.get('docType') || '').trim();
  const file = form.get('file');
  if (!isOwnerType(ownerType) || !ownerId) return err('ownerType and ownerId are required.', 400);
  if (!docType) return err('Document type is required.', 400);
  if (!file || typeof file === 'string' || !(file instanceof File)) {
    return err('Please choose a file to upload.', 400);
  }
  const db = getDb();
  if (!canAccess(db, auth, ownerType, ownerId)) {
    return err('You do not have access to upload documents for this owner.', 403);
  }
  if (!ALLOWED_MIME.has(file.type)) {
    return err('Only PDF and photo files (JPG, PNG, WebP, GIF) are allowed.', 400);
  }
  if (file.size > MAX_SIZE) return err('File size must not exceed 8MB.', 400);
  const ext = path.extname(file.name || '').toLowerCase() || (file.type === 'application/pdf' ? '.pdf' : '.jpg');
  const dir = path.join(UPLOAD_DIR, 'documents');
  fs.mkdirSync(dir, { recursive: true });
  const uniqueName = `${Date.now()}-${uid()}${ext}`;
  const relPath = `documents/${uniqueName}`;
  const buf = Buffer.from(await file.arrayBuffer());
  fs.writeFileSync(path.join(dir, uniqueName), buf);
  const info = db
    .prepare(
      'INSERT INTO documents (owner_type, owner_id, doc_type, file_name, mime, size, path) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(ownerType, ownerId, docType, file.name || uniqueName, file.type, file.size, relPath);
  const row = db.prepare('SELECT * FROM documents WHERE id = ?').get(Number(info.lastInsertRowid));
  return json({ ok: true, document: row }, 201);
}

export async function DELETE(req: Request) {
  const auth = requireAuth(req);
  if (auth instanceof Response) return auth;
  const id = Number(new URL(req.url).searchParams.get('id'));
  if (!id) return err('Document id is required.', 400);
  const db = getDb();
  const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as
    | { id: number; owner_type: string; owner_id: number; path: string }
    | undefined;
  if (!doc) return err('Document not found.', 404);
  if (!isOwnerType(doc.owner_type) || !canAccess(db, auth, doc.owner_type, doc.owner_id)) {
    return err('You do not have access to delete this document.', 403);
  }
  try {
    const abs = path.resolve(UPLOAD_DIR, doc.path);
    if (abs.startsWith(path.resolve(UPLOAD_DIR)) && fs.existsSync(abs)) fs.unlinkSync(abs);
  } catch {
    // File already gone — still remove the record.
  }
  db.prepare('DELETE FROM documents WHERE id = ?').run(id);
  return json({ ok: true, deleted: true });
}
